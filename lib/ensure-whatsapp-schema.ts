import { db } from "@/lib/db";

let ready = false;

export async function ensureWhatsappSchema() {
  if (ready) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_configuracao (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      numero TEXT NOT NULL DEFAULT '+55 71 98831-3337',
      ia_24h BOOLEAN NOT NULL DEFAULT true,
      humano_seg_sex_inicio TIME NOT NULL DEFAULT '08:00',
      humano_seg_sex_fim TIME NOT NULL DEFAULT '18:00',
      humano_sab_inicio TIME NOT NULL DEFAULT '08:00',
      humano_sab_fim TIME NOT NULL DEFAULT '14:00',
      humano_domingo BOOLEAN NOT NULL DEFAULT false,
      timezone TEXT NOT NULL DEFAULT 'America/Bahia',
      provedor TEXT NOT NULL DEFAULT 'META_CLOUD_API',
      conectado BOOLEAN NOT NULL DEFAULT false,
      phone_number_id TEXT,
      waba_id TEXT,
      pix_chave TEXT,
      pix_titular TEXT,
      pix_cnpj TEXT,
      pix_banco TEXT,
      atualizado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    INSERT INTO whatsapp_configuracao (
      id, numero, ia_24h,
      humano_seg_sex_inicio, humano_seg_sex_fim,
      humano_sab_inicio, humano_sab_fim,
      humano_domingo, timezone, provedor, conectado
    )
    VALUES (
      1, '+55 71 98831-3337', true,
      '08:00', '18:00',
      '08:00', '14:00',
      false, 'America/Bahia', 'META_CLOUD_API', false
    )
    ON CONFLICT (id) DO NOTHING;
  `);

  ready = true;
}
