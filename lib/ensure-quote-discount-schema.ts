import {db} from "@/lib/db";
let pending:Promise<void>|null=null;
export function ensureQuoteDiscountSchema(){
 if(!pending)pending=db.query(`ALTER TABLE processos ADD COLUMN IF NOT EXISTS desconto_tipo TEXT;
  ALTER TABLE processos ADD COLUMN IF NOT EXISTS desconto_valor NUMERIC(12,2);`).then(()=>{}).catch(error=>{pending=null;throw error;});
 return pending;
}
