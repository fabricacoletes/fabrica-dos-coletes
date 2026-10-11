import {db} from "@/lib/db";
import {createHash} from "crypto";
let ready:Promise<unknown>|undefined;
export async function ensureManualPaymentIdempotencySchema(){
 if(!ready)ready=db.query(`
 ALTER TABLE pagamentos_contas_pagar ADD COLUMN IF NOT EXISTS solicitacao_id uuid;
 ALTER TABLE pagamentos_contas_pagar ADD COLUMN IF NOT EXISTS solicitacao_hash text;
 ALTER TABLE pagamentos_contas_pagar ADD COLUMN IF NOT EXISTS solicitacao_resposta jsonb;
 CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_contas_pagar_solicitacao_unica ON pagamentos_contas_pagar(conta_pagar_id,solicitacao_id) WHERE solicitacao_id IS NOT NULL;
 ALTER TABLE recebimentos_manuais ADD COLUMN IF NOT EXISTS solicitacao_id uuid;
 ALTER TABLE recebimentos_manuais ADD COLUMN IF NOT EXISTS solicitacao_hash text;
 ALTER TABLE recebimentos_manuais ADD COLUMN IF NOT EXISTS solicitacao_resposta jsonb;
 CREATE UNIQUE INDEX IF NOT EXISTS recebimentos_manuais_solicitacao_unica ON recebimentos_manuais(conta_receber_id,solicitacao_id) WHERE solicitacao_id IS NOT NULL;
 `).catch(e=>{ready=undefined;throw e;});await ready;
}
export const manualPaymentHash=(valor:number,observacao:string|null)=>createHash("sha256").update(JSON.stringify({centavos:Math.round(valor*100),observacao})).digest("hex");
