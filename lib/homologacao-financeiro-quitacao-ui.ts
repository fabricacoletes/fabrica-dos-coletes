import {db} from "@/lib/db";
export const financeiroUI78Isolado=()=>process.env.HOMOLOGACAO_ISOLADA==="SIM"&&process.env.RAILWAY_PROJECT_ID==="0576e009-73a6-4963-8890-5be4b3d86885"&&process.env.RAILWAY_ENVIRONMENT_ID==="f7b83f65-2649-4cec-b65e-c22f9979fb47"&&process.env.RAILWAY_SERVICE_ID==="36d533d8-792e-40ad-87f0-d8e4810624e6";
let ready:Promise<unknown>|undefined;
export async function ensureFinanceiroUI78(){
 if(!financeiroUI78Isolado())throw Error("Ambiente isolado obrigatório.");
 if(!ready)ready=db.query(`CREATE TABLE IF NOT EXISTS homolog_financeiro_ui78(
 usuario_id uuid NOT NULL,tipo text NOT NULL CHECK(tipo IN ('pagar','receber')),conta_id uuid NOT NULL,
 falha_chave uuid,retentativa_chave uuid,PRIMARY KEY(usuario_id,tipo));`).catch(e=>{ready=undefined;throw e;});await ready;
}
export async function falharRespostaFinanceiroUI78(tipo:"pagar"|"receber",id:string,userId:string,chave:string|undefined,repetido=false){
 if(!financeiroUI78Isolado()||!chave)return false;
 await ensureFinanceiroUI78();const table=tipo==="pagar"?"contas_pagar":"contas_receber",ledger=tipo==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=tipo==="pagar"?"conta_pagar_id":"conta_receber_id";
 const tag="HOMOLOG_UI78:"+userId+":"+tipo;
 const own=(await db.query("SELECT f.conta_id FROM homolog_financeiro_ui78 f JOIN "+table+" c ON c.id=f.conta_id WHERE f.usuario_id=$1 AND f.tipo=$2 AND f.conta_id=$3 AND c.descricao=$4 AND c.observacoes=$4",[userId,tipo,id,tag])).rowCount;
 const off=(await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount;
 if(!own||!off)return false;
 const payment=(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1 AND solicitacao_id=$2 AND valor=0.70 AND observacao=$3 AND registrado_por=$4",[id,chave,"HOMOLOG_UI78_"+tipo+"_QUITACAO",userId])).rowCount;
 if(!payment)return false;
 if(repetido){await db.query("UPDATE homolog_financeiro_ui78 SET retentativa_chave=$4 WHERE usuario_id=$1 AND tipo=$2 AND conta_id=$3 AND falha_chave=$4",[userId,tipo,id,chave]);return false;}
 const falhar=(await db.query("UPDATE homolog_financeiro_ui78 SET falha_chave=$4 WHERE usuario_id=$1 AND tipo=$2 AND conta_id=$3 AND falha_chave IS NULL",[userId,tipo,id,chave])).rowCount===1;
 // Atraso exclusivo da primeira resposta incerta da fixture própria, depois do commit.
 if(falhar)await new Promise(resolve=>setTimeout(resolve,10000));
 return falhar;
}
