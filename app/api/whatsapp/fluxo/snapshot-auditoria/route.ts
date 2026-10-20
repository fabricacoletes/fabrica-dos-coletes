import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";

export const runtime="nodejs";
export const dynamic="force-dynamic";

// Fixed, authenticated read-only snapshot. No schema preparation or client identifiers.
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401,headers:{"Cache-Control":"no-store"}});
 const client=await db.connect();
 try{
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await client.query("SET LOCAL statement_timeout = '5s'");
  const result=await client.query("SELECT id,nome,rascunho,publicado,publicado_em,atualizado_em,transaction_timestamp() AS consultado_em FROM whatsapp_fluxos WHERE id=1");
  const flags=await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  const table=await client.query("SELECT to_regclass('public.whatsapp_fluxo_estados_experimentais') AS tabela");
  let estados:any[]= [];
  if(table.rows[0]?.tabela){
   const state=await client.query("SELECT bloco_atual,versao_publicada_em,aguardando_cliente,count(*)::integer AS quantidade FROM whatsapp_fluxo_estados_experimentais GROUP BY bloco_atual,versao_publicada_em,aguardando_cliente ORDER BY bloco_atual,versao_publicada_em");
   estados=state.rows;
  }
  await client.query("ROLLBACK");
  if(!result.rows[0])return Response.json({ok:false,erro:"Fluxograma não encontrado."},{status:404,headers:{"Cache-Control":"no-store"}});
  return Response.json({ok:true,somenteLeitura:true,origem:"PostgreSQL da própria instância; snapshot bruto sem migração",fluxo:result.rows[0],
   configuracao:flags.rows[0]??null,estadosAgregados:estados,
   executor:{commit:process.env.RAILWAY_GIT_COMMIT_SHA??null,
    habilitado:process.env.WHATSAPP_NOVO_FLUXO_EXECUTOR==="true",
    somenteTeste:process.env.WHATSAPP_IA_TEST_ONLY==="true",
    sombra:process.env.WHATSAPP_NOVO_FLUXO_SOMBRA==="true"}},
   {headers:{"Cache-Control":"no-store"}});
 }catch{
  await client.query("ROLLBACK").catch(()=>{});
  return Response.json({ok:false,erro:"Não foi possível consultar o snapshot somente de leitura."},{status:500,headers:{"Cache-Control":"no-store"}});
 }finally{client.release();}
}
