import {createHash} from "crypto";
import {db} from "@/lib/db";
let ready:Promise<unknown>|undefined;
export async function ensurePaymentIdempotencySchema(){
 if(!ready)ready=db.query(`ALTER TABLE pagamentos ADD COLUMN IF NOT EXISTS solicitacao_id uuid;
  ALTER TABLE pagamentos ADD COLUMN IF NOT EXISTS solicitacao_hash text;
  CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_solicitacao_unica ON pagamentos(processo_id,solicitacao_id) WHERE solicitacao_id IS NOT NULL;`).catch(e=>{ready=undefined;throw e;});
 await ready;
}
export async function paymentRequestHash(forma:string,valor:number,parcelas:number,observacao:string|null,arquivo:FormDataEntryValue|null){
 const file=arquivo instanceof File&&arquivo.size>0?{nome:arquivo.name,tipo:arquivo.type,sha256:createHash("sha256").update(new Uint8Array(await arquivo.arrayBuffer())).digest("hex")}:null;
 return createHash("sha256").update(JSON.stringify({forma,valor:forma==="PIX"?valor:null,parcelas:forma==="CARTAO"?parcelas:null,observacao,arquivo:file})).digest("hex");
}
