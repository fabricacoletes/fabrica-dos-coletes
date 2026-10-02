import { db } from "@/lib/db";

let ready = false;

export async function ensureCaixaSchema() {
  if (ready) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS caixa_configuracoes (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      saldo_inicial NUMERIC(12,2) NOT NULL DEFAULT 0,
      atualizado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    INSERT INTO caixa_configuracoes (id, saldo_inicial)
    VALUES (1, 0)
    ON CONFLICT (id) DO NOTHING;
  `);

  ready = true;
}
