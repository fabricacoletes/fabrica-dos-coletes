import {db} from "@/lib/db";
let pending:Promise<void>|null=null;
/** Amplia apenas a validação das formas, sem reescrever pagamentos antigos. */
export function ensurePaymentMethodsSchema(){
 if(!pending)pending=db.query(`
 DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='pagamentos'::regclass
    AND conname='pagamentos_forma_check' AND pg_get_constraintdef(oid) NOT LIKE '%CARTAO_DEBITO%') THEN
   ALTER TABLE pagamentos DROP CONSTRAINT pagamentos_forma_check;
   ALTER TABLE pagamentos ADD CONSTRAINT pagamentos_forma_check CHECK (forma IN ('PIX','DINHEIRO','CARTAO','CARTAO_DEBITO'));
  END IF;
 END $$;
 `).then(()=>{}).catch(error=>{pending=null;throw error;});
 return pending;
}
