import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureProdutosUI144,produtosUI144Hash} from "@/lib/homologacao-produtos-leitura";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida."},{status:400});
 await ensureProdutosUI144();const tag="HOMOLOG_UI144:"+session.userId,c=await db.connect();let tx=false,discard=false;
 try{
  await c.query("BEGIN");tx=true;await c.query("SET LOCAL lock_timeout='3s'");await c.query("SET LOCAL statement_timeout='10s'");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const off=async()=>Boolean((await c.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
  if(!await off())throw Error("Automações devem permanecer desligadas.");
  const own=(await c.query("SELECT * FROM homolog_produtos_ui144 WHERE usuario_id=$1 FOR UPDATE",[session.userId])).rows[0];
  if(acao==="preparar"){
   if(own)throw Error("Conclua a conferência da fixture anterior antes de preparar novamente.");
   await c.query("INSERT INTO homolog_produtos_ui144(usuario_id,tag,hash_antes) VALUES($1,$2,$3)",[session.userId,tag,await produtosUI144Hash()]);await c.query("COMMIT");tx=false;
   return Response.json({ok:true,limite:"Abra Produtos UI144. Primeira leitura503: erro sem catálogo/totais. Atualizar lista: resposta200 sem produtos deve continuar como erro. Atualizar novamente: catálogo recuperado. Não edite registros. Volte para verificar e remover somente o marcador próprio; nenhuma fixture comercial criada."});
  }
  if(!own||own.tag!==tag)throw Error("Prepare primeiro o marcador próprio UI144.");
  const testes:{nome:string;passou:boolean}[]=[],add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  add("Marcador pertence ao operador autenticado",own.usuario_id===session.userId&&own.tag===tag);
  add("503 controlado consumido pela primeira leitura",own.leituras>=1);
  add("200 malformado consumido pela segunda leitura",own.leituras>=2);
  add("Terceira leitura saudável executada",own.leituras===3);
  add("Catálogo e configurações de automação intactos",own.hash_antes===await produtosUI144Hash());
  add("Chave Geral, IA e follow-ups permanecem OFF",await off());
  if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");tx=false;return Response.json({ok:false,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Marcador preservado; conclua a recuperação UI antes de repetir a conferência."},{status:409})}
  const deleted=await c.query("DELETE FROM homolog_produtos_ui144 WHERE usuario_id=$1 AND tag=$2",[session.userId,tag]);
  add("Somente marcador próprio removido",deleted.rowCount===1);
  add("Nenhum marcador próprio remanescente",(await c.query("SELECT usuario_id FROM homolog_produtos_ui144 WHERE usuario_id=$1",[session.userId])).rows.length===0);
  await c.query("COMMIT");tx=false;
  const payload={ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Leituras HTTP controladas autenticadas em URL exclusiva UI144. Marcador próprio removido; hashes de Produtos/automação intactos. Estados visuais observados separadamente no navegador. Sem cadastros comerciais, estoque, pagamentos ou mensagens; não certifica perda real de rede."};
  console.info("HOMOLOG_RESULT144 "+JSON.stringify({etapa:144,executado_em:new Date().toISOString(),resultado:payload}));return Response.json(payload);
 }catch(e){if(tx)try{await c.query("ROLLBACK")}catch{discard=true}return Response.json({ok:false,erro:(e as Error).message},{status:500})}finally{c.release(discard)}
}
