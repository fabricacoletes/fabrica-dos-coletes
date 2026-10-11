import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
let ready:Promise<unknown>|undefined;
export async function ensureProducaoUI91(){
 if(!financeiroUI71Isolado())throw Error('Ambiente isolado obrigatório.');
 if(!ready)ready=db.query('CREATE TABLE IF NOT EXISTS homolog_producao_ui91(usuario_id uuid PRIMARY KEY,processo_id uuid NOT NULL,falhou boolean NOT NULL DEFAULT false,recuperou boolean NOT NULL DEFAULT false)').catch(e=>{ready=undefined;throw e});await ready;
}
export async function falharLeituraProducaoUI91(userId:string){
 if(!financeiroUI71Isolado())return false;await ensureProducaoUI91();
 const tag='HOMOLOG_UI91:'+userId;
 const own="usuario_id=$1 AND EXISTS(SELECT 1 FROM processos p WHERE p.id=homolog_producao_ui91.processo_id AND p.origem=$2 AND p.vendedor_id=$1 AND p.observacoes=$2 AND p.valor_pago=0) AND EXISTS(SELECT 1 FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false)";
 if((await db.query('UPDATE homolog_producao_ui91 SET falhou=true WHERE '+own+' AND falhou=false RETURNING processo_id',[userId,tag])).rowCount===1)return true;
 await db.query('UPDATE homolog_producao_ui91 SET recuperou=true WHERE '+own+' AND falhou=true AND recuperou=false',[userId,tag]);return false;
}
