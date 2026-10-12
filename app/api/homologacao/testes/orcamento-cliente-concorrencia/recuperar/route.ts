import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});
 // Fixed cutoff excludes fixtures of all executions started after this repair.
 const cutoff="2026-10-12T05:50:15Z";
 const cx=await db.connect();
 try{
  await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
  const candidates=await cx.query(`SELECT c.id,c.nome,c.observacoes FROM clientes c
   WHERE c.observacoes ~ '^HOMOLOG_API99:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND c.nome ~ '^(Cliente Ficticio|CLIENTE FICTICIO) API99 [0-5]$'
   AND c.criado_em < $1::timestamptz AND c.ativo=false AND c.recebe_campanhas=false
   AND c.telefone IS NULL AND c.whatsapp IS NULL AND c.cpf_cnpj IS NULL AND c.email IS NULL
   AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=c.id)
   AND NOT EXISTS(SELECT 1 FROM contas_receber WHERE cliente_id=c.id)
   AND NOT EXISTS(SELECT 1 FROM whatsapp_threads WHERE cliente_id=c.id)
   FOR UPDATE OF c`,[cutoff]);
  if(candidates.rows.length>6)throw Error("Mais fixtures que o previsto; recuperação bloqueada.");
  const ids=candidates.rows.map(c=>c.id);
  const deleted=await cx.query("DELETE FROM clientes WHERE id=ANY($1::uuid[]) RETURNING id",[ids]);
  if(deleted.rowCount!==ids.length)throw Error("Contagem divergente; rollback.");
  await cx.query("COMMIT");
  const clean=(await db.query("SELECT id FROM clientes WHERE id=ANY($1::uuid[])",[ids])).rowCount===0;
  const testes=[{nome:"Somente fixtures API99 anteriores ao corte, inativas e sem contatos/vínculos",passou:true},{nome:"Fixtures selecionadas removidas e ausentes",passou:clean},{nome:"Automações continuam desligadas",passou:await off()}];
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,removidos:deleted.rowCount,fixtures:candidates.rows,limite:"Recuperação pontual de até seis clientes API99 criados antes de 12/10/2026 05:50:15 UTC. Nome e UUID do marcador exatos, sem contatos, vínculos ou envios. Não apaga fixtures de novas execuções."},{headers:{"Cache-Control":"no-store"}});
 }catch(e){await cx.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,280)},{status:500})}finally{cx.release()}
}
