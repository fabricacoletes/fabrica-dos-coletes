import {db} from "@/lib/db";
// One controlled POST response failure after a committed operation, only on an owned disposable fixture.
export async function falharRespostaEdicaoFixture(id:string,userId:string,tipo:"EDICAO"){
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return false;
 const tag="HOMOLOG_UI55:"+userId;
 const p=(await db.query("SELECT origem,vendedor_id FROM processos WHERE id=$1",[id])).rows[0];
 if(p?.origem!==tag||p.vendedor_id!==userId)return false;
 const c=await db.connect();
 try{
  await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const own=(await c.query("SELECT id FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3",[id,tag,userId])).rowCount;
  const off=(await c.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount;
  const event="HOMOLOG_FALHA_UI55_"+tipo;
  const exists=(await c.query("SELECT id FROM processo_historico WHERE processo_id=$1 AND tipo_evento=$2",[id,event])).rowCount;
  const ready=(await c.query("SELECT id FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3 AND observacoes='HOMOLOG_UI55_EDITADA'",[id,tag,userId])).rowCount;
  const fail=Boolean(own&&off&&ready&&!exists);
  if(fail)await c.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id) VALUES($1,$2,'Falha HTTP 503 da resposta POST simulada após gravação fictícia',$3)",[id,event,userId]);
  await c.query("COMMIT");return fail;
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
