import {db} from "@/lib/db";
import {createHash} from "crypto";
import type {ManualAccountInput} from "@/lib/manual-account-input";
let ready:Promise<unknown>|undefined;
export async function ensureManualAccountIdempotencySchema(){
 if(!ready)ready=db.query(`CREATE TABLE IF NOT EXISTS contas_manuais_solicitacoes (
  usuario_id UUID NOT NULL,tipo TEXT NOT NULL CHECK(tipo IN('pagar','receber')),
  solicitacao_id UUID NOT NULL,solicitacao_hash TEXT NOT NULL,
  conta_id UUID NOT NULL,resposta JSONB NOT NULL,criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(usuario_id,tipo,solicitacao_id)
 );`).catch(e=>{ready=undefined;throw e});
 await ready;
}
export function manualAccountRequestKey(body:unknown){
 const value=(body as Record<string,unknown>)?.solicitacao_id;
 if(value===undefined||value===null||value==="")return null;
 if(typeof value!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))throw Error("Chave de solicitação inválida.");
 return value.toLowerCase();
}
export const manualAccountHash=(i:ManualAccountInput)=>createHash("sha256").update(JSON.stringify({...i,valor:Math.round(i.valor*100)})).digest("hex");
