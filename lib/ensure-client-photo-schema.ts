import {db} from "@/lib/db";
let ready:Promise<void>|undefined;
const columns=["observacoes","endereco_tipo","foto_url","foto_path","foto_mime"];
export async function ensureClientPhotoSchema(){
 if(!ready)ready=(async()=>{
  // Do not take an ACCESS EXCLUSIVE table lock on an already current schema.
  const existing=await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='clientes' AND column_name=ANY($1::text[])",[columns]);
  const present=new Set(existing.rows.map(r=>r.column_name));
  const missing=columns.filter(c=>!present.has(c));if(!missing.length)return;
  const client=await db.connect();try{
   await client.query("BEGIN");await client.query("SET LOCAL lock_timeout='3s'");
   for(const column of missing)await client.query('ALTER TABLE clientes ADD COLUMN IF NOT EXISTS "'+column+'" TEXT');
   await client.query("COMMIT");
  }catch(e){await client.query("ROLLBACK");throw e}finally{client.release()}
 })().catch(e=>{ready=undefined;throw e});
 await ready;
}
