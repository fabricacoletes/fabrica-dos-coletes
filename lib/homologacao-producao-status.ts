import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
let ready:Promise<unknown>|undefined;
export async function ensureProducaoUI92(){
 if(!financeiroUI71Isolado())throw Error('Ambiente isolado obrigatório.');
 if(!ready)ready=(async()=>{await db.query('CREATE TABLE IF NOT EXISTS homolog_producao_ui92(usuario_id uuid PRIMARY KEY,processo_id uuid NOT NULL,falhou boolean NOT NULL DEFAULT false,recuperou boolean NOT NULL DEFAULT false)');await db.query('ALTER TABLE homolog_producao_ui92 ADD COLUMN IF NOT EXISTS cliente_id uuid');})().catch(e=>{ready=undefined;throw e});await ready;
}
const own="usuario_id=$1 AND EXISTS(SELECT 1 FROM processos p WHERE p.id=homolog_producao_ui92.processo_id AND p.origem=$2 AND p.observacoes=$2 AND p.vendedor_id=$1 AND p.status='LAYOUT_APROVACAO' AND p.valor_pago=0) AND EXISTS(SELECT 1 FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false)";
export async function falharStatusProducaoUI92(userId:string,id:string,status:string){
 if(!financeiroUI71Isolado()||status!=='LAYOUT_APROVACAO')return false;await ensureProducaoUI92();
 const failed=(await db.query('UPDATE homolog_producao_ui92 SET falhou=true WHERE '+own+' AND processo_id=$3 AND falhou=false RETURNING processo_id',[userId,'HOMOLOG_UI92:'+userId,id])).rowCount===1;
 if(failed)await new Promise(r=>setTimeout(r,10000));return failed;
}
export async function confirmarLeituraStatusUI92(userId:string){
 if(!financeiroUI71Isolado())return;await ensureProducaoUI92();await db.query('UPDATE homolog_producao_ui92 SET recuperou=true WHERE '+own+' AND falhou=true AND recuperou=false',[userId,'HOMOLOG_UI92:'+userId]);
}
