import { db } from "@/lib/db";

let ready=false;

export async function ensureProcessLifecycleSchema(){
  if(ready)return;

  await db.query(`
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS data_aprovacao_layout TIMESTAMPTZ;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS layout_aprovado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL;
  `);

  ready=true;
}
