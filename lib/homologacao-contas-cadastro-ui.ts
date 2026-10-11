import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
let ready:Promise<unknown>|undefined;
export const cadastroUI84Tag=(user:string,tipo:string)=>"HOMOLOG_UI84:"+user+":"+tipo;
export async function ensureCadastroUI84(){
 if(!financeiroUI71Isolado())throw Error("Ambiente isolado obrigatório.");
 if(!ready)ready=db.query(`CREATE TABLE IF NOT EXISTS homolog_contas_cadastro_ui84(usuario_id uuid NOT NULL,tipo text NOT NULL CHECK(tipo IN('pagar','receber')),falha_chave uuid,retentativa_chave uuid,PRIMARY KEY(usuario_id,tipo));`).catch(e=>{ready=undefined;throw e});await ready;
}
export async function falharCadastroUI84(tipo:"pagar"|"receber",id:string,user:string,key:string|null,repetido=false){
 if(!financeiroUI71Isolado()||!key)return false;
 await ensureCadastroUI84();const table=tipo==="pagar"?"contas_pagar":"contas_receber",tag=cadastroUI84Tag(user,tipo);
 const own=(await db.query("SELECT c.id FROM "+table+" c JOIN homolog_contas_cadastro_ui84 f ON f.usuario_id=$1 AND f.tipo=$2 JOIN contas_manuais_solicitacoes s ON s.usuario_id=f.usuario_id AND s.tipo=f.tipo AND s.conta_id=c.id AND s.solicitacao_id=$4 WHERE c.id=$3 AND c.descricao=$5 AND c.observacoes=$5 AND c.valor=1 AND COALESCE(c.valor_pago,0)=0",[user,tipo,id,key,tag])).rowCount;
 const off=(await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount;
 if(!own||!off)return false;
 if(repetido){await db.query("UPDATE homolog_contas_cadastro_ui84 SET retentativa_chave=$3 WHERE usuario_id=$1 AND tipo=$2 AND falha_chave=$3",[user,tipo,key]);return false;}
 const fail=(await db.query("UPDATE homolog_contas_cadastro_ui84 SET falha_chave=$3 WHERE usuario_id=$1 AND tipo=$2 AND falha_chave IS NULL",[user,tipo,key])).rowCount===1;
 if(fail)await new Promise(r=>setTimeout(r,10000));return fail;
}
