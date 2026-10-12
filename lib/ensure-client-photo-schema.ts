import { db } from "@/lib/db";

let ready=false;

export async function ensureClientPhotoSchema(){
  if(ready)return;
  await db.query(`
    ALTER TABLE clientes ADD COLUMN IF NOT EXISTS observacoes TEXT;
    ALTER TABLE clientes ADD COLUMN IF NOT EXISTS endereco_tipo TEXT;
    ALTER TABLE clientes ADD COLUMN IF NOT EXISTS foto_url TEXT;
    ALTER TABLE clientes ADD COLUMN IF NOT EXISTS foto_path TEXT;
    ALTER TABLE clientes ADD COLUMN IF NOT EXISTS foto_mime TEXT;
  `);
  ready=true;
}
