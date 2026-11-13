import {createHash} from "crypto";
import {db} from "@/lib/db";

// Nunca modificar o esquema de pagamentos durante uma solicitação HTTP.
// A migração de idempotência precisa ser aprovada e executada separadamente.
export async function ensurePaymentIdempotencySchema(){
  const result=await db.query(`
    SELECT
      EXISTS(SELECT 1 FROM information_schema.columns
             WHERE table_schema=current_schema() AND table_name='pagamentos' AND column_name='solicitacao_id') AS has_id,
      EXISTS(SELECT 1 FROM information_schema.columns
             WHERE table_schema=current_schema() AND table_name='pagamentos' AND column_name='solicitacao_hash') AS has_hash,
      EXISTS(SELECT 1 FROM pg_indexes
             WHERE schemaname=current_schema() AND tablename='pagamentos' AND indexname='pagamentos_solicitacao_unica') AS has_index
  `);
  const row=result.rows[0];
  if(!row?.has_id||!row?.has_hash||!row?.has_index){
    throw new Error("Estrutura de idempotência de pagamentos não instalada. Execute a migração aprovada antes de registrar pagamentos.");
  }
}
export async function paymentRequestHash(forma:string,valor:number,parcelas:number,observacao:string|null,arquivo:FormDataEntryValue|null,dataPagamento?:string){
 const file=arquivo instanceof File&&arquivo.size>0?{nome:arquivo.name,tipo:arquivo.type,sha256:createHash("sha256").update(new Uint8Array(await arquivo.arrayBuffer())).digest("hex")}:null;
 return createHash("sha256").update(JSON.stringify({forma,valor,parcelas:forma==="CARTAO"?parcelas:null,observacao,arquivo:file,...(dataPagamento?{dataPagamento}:{})})).digest("hex");
}
