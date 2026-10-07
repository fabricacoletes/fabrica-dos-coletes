import { db } from "@/lib/db";

export async function ensureWhatsappFlowSchema(){
  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_fluxos (
      id integer PRIMARY KEY,
      nome text NOT NULL DEFAULT 'Fluxo principal',
      rascunho jsonb NOT NULL DEFAULT '{"nodes":[],"edges":[]}'::jsonb,
      publicado jsonb,
      publicado_em timestamptz,
      atualizado_em timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.query(`
    INSERT INTO whatsapp_fluxos (id,nome)
    VALUES (1,'Fluxo principal')
    ON CONFLICT (id) DO NOTHING
  `);
}
