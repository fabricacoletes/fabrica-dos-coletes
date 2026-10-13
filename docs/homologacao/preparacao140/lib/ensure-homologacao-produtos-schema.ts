import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
let pending:Promise<void>|undefined;
export async function ensureHomologacaoProdutosSchema(){
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM")return;
 if(!financeiroUI71Isolado())throw Error("Ambiente isolado obrigatório.");
 if(!pending)pending=(async()=>{
  const cx=await db.connect();let discard=false;
  try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   await cx.query("SELECT pg_advisory_xact_lock(hashtext('homolog-produtos-base-schema'))");
   await cx.query(`ALTER TABLE produtos ADD COLUMN IF NOT EXISTS tipo text;
   ALTER TABLE produtos ADD COLUMN IF NOT EXISTS tecido text;
   ALTER TABLE produtos ADD COLUMN IF NOT EXISTS publico text;
   ALTER TABLE produtos ADD COLUMN IF NOT EXISTS manga text;
   ALTER TABLE produtos ADD COLUMN IF NOT EXISTS ncm text;
   ALTER TABLE produtos ADD COLUMN IF NOT EXISTS cfop_padrao text;
   ALTER TABLE produtos ADD COLUMN IF NOT EXISTS cst_csosn text;
   ALTER TABLE produtos ADD COLUMN IF NOT EXISTS dados_fiscais jsonb NOT NULL DEFAULT '{}'::jsonb;
   ALTER TABLE produtos ALTER COLUMN preco DROP NOT NULL;
   ALTER TABLE produto_automacoes ADD COLUMN IF NOT EXISTS regra_especial text;
   ALTER TABLE produto_automacoes ADD COLUMN IF NOT EXISTS criado_em timestamptz DEFAULT now();
   ALTER TABLE produto_automacoes ADD COLUMN IF NOT EXISTS atualizado_em timestamptz DEFAULT now();`);
   await cx.query("COMMIT");
  }catch(e){try{await cx.query("ROLLBACK")}catch{discard=true}throw e}
  finally{cx.release(discard)}
 })().catch(e=>{pending=undefined;throw e});
 await pending;
}
