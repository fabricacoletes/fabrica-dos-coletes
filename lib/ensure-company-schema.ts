import { db } from "@/lib/db";

let ready = false;

export async function ensureCompanySchema() {
  if (ready) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS empresa_configuracao (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      razao_social TEXT,
      nome_fantasia TEXT,
      cnpj TEXT,
      cep TEXT,
      logradouro TEXT,
      numero TEXT,
      complemento TEXT,
      bairro TEXT,
      cidade TEXT,
      uf TEXT,
      whatsapp TEXT,
      email TEXT,
      atualizado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Novas configurações usam dez dias úteis; valores já configurados são preservados.
    ALTER TABLE empresa_configuracao ADD COLUMN IF NOT EXISTS prazo_entrega_dias_uteis INTEGER NOT NULL DEFAULT 10;
    ALTER TABLE empresa_configuracao ALTER COLUMN prazo_entrega_dias_uteis SET DEFAULT 10;

    INSERT INTO empresa_configuracao (
      id, razao_social, nome_fantasia, cnpj, cep, logradouro, numero,
      complemento, bairro, cidade, uf, whatsapp, email
    ) VALUES (
      1,
      'Fil do Brasil Industria e Comercio LTDA',
      'Sttaf Sport - Fábrica dos Coletes',
      '52.261.915/0001-54',
      '41.338-700',
      'Estrada da Paciência',
      '55',
      'Loja Térreo',
      'Cajazeiras VIII',
      'Salvador',
      'BA',
      '+55 71 98831-3337',
      'fabrica.coletes@gmail.com'
    )
    ON CONFLICT (id) DO NOTHING;
  `);

  ready = true;
}
