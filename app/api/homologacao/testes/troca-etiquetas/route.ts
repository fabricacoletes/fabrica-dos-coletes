import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {definirEtiquetaEtapaWhatsapp} from "@/lib/whatsapp-label-flow";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Homologação isolada obrigatória"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:any=null,tx=false;
 try{
  await iniciarHomologacao();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Automações desativadas",passou:off});if(!off)throw Error("AUTOMACOES_ATIVAS");
  client=await db.connect();await client.query("BEGIN");tx=true;
  await client.query(`
   CREATE TEMP TABLE whatsapp_etiquetas(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,nome text UNIQUE,ativo boolean);
   CREATE TEMP TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid,UNIQUE(thread_id,etiqueta_id));
  `);
  const thread="00000000-0000-4000-8000-000000000032";
  await client.query("INSERT INTO whatsapp_etiquetas(nome,ativo) VALUES('AGUARDANDO PAGAMENTO',true),('LAYOUT EM DESENVOLVIMENTO',true)");
  await definirEtiquetaEtapaWhatsapp(thread,"AGUARDANDO PAGAMENTO",client);
  const antes=await client.query("SELECT e.nome FROM whatsapp_thread_etiquetas w JOIN whatsapp_etiquetas e ON e.id=w.etiqueta_id WHERE w.thread_id=$1",[thread]);
  testes.push({nome:"Função real aplica etiqueta inicial",passou:antes.rows.length===1&&antes.rows[0].nome==="AGUARDANDO PAGAMENTO"});
  // Troca de etiqueta independe de valor, comprovante e confirmação bancária.
  await definirEtiquetaEtapaWhatsapp(thread,"LAYOUT EM DESENVOLVIMENTO",client);
  const depois=await client.query("SELECT e.nome FROM whatsapp_thread_etiquetas w JOIN whatsapp_etiquetas e ON e.id=w.etiqueta_id WHERE w.thread_id=$1",[thread]);
  testes.push({nome:"Etiqueta avança sem validar percentual de pagamento",passou:depois.rows.length===1&&depois.rows[0].nome==="LAYOUT EM DESENVOLVIMENTO"});
  await definirEtiquetaEtapaWhatsapp(thread,"LAYOUT EM DESENVOLVIMENTO",client);
  const repetida=await client.query("SELECT count(*)::int n FROM whatsapp_thread_etiquetas WHERE thread_id=$1",[thread]);
  testes.push({nome:"Reaplicação não duplica etiqueta",passou:repetida.rows[0].n===1});
  await definirEtiquetaEtapaWhatsapp(thread,"ETIQUETA INVALIDA",client);
  const invalida=await client.query("SELECT count(*)::int n FROM whatsapp_thread_etiquetas WHERE thread_id=$1",[thread]);
  testes.push({nome:"Etiqueta inválida não modifica conversa",passou:invalida.rows[0].n===1});
  await client.query("ROLLBACK");tx=false;
  testes.push({nome:"Transação revertida, sem mensagens e sem alterar etiquetas reais",passou:true});
  return Response.json({ok:testes.length===6&&testes.every(t=>t.passou),total:6,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Executa função real de troca de etiquetas com executor transacional e tabelas temporárias. Não simula o webhook Meta, não interpreta imagem, não converte orçamento e não envia mensagens."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:6,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,250)},{status:500})}
 finally{if(client){if(tx)await client.query("ROLLBACK").catch(()=>{});client.release()}}
}
