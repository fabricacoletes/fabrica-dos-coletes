import { db } from "@/lib/db";

let ready = false;

export async function ensureFiscalSchema() {
  if (ready) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS fiscal_configuracao (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      provedor TEXT NOT NULL DEFAULT 'GENERIC',
      ambiente TEXT NOT NULL DEFAULT 'HOMOLOGACAO',
      conectado BOOLEAN NOT NULL DEFAULT false,
      configuracao JSONB NOT NULL DEFAULT '{}'::jsonb,
      atualizado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    INSERT INTO fiscal_configuracao (id)
    VALUES (1)
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS fiscal_documentos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      processo_id UUID NOT NULL REFERENCES processos(id) ON DELETE RESTRICT,
      tipo TEXT NOT NULL DEFAULT 'NFE',
      status TEXT NOT NULL DEFAULT 'RASCUNHO',
      provedor TEXT NOT NULL DEFAULT 'GENERIC',
      numero_externo TEXT,
      chave_acesso TEXT,
      protocolo TEXT,
      dados_emitente JSONB NOT NULL DEFAULT '{}'::jsonb,
      dados_destinatario JSONB NOT NULL DEFAULT '{}'::jsonb,
      dados_fiscais JSONB NOT NULL DEFAULT '{}'::jsonb,
      valor_total NUMERIC(12,2) NOT NULL DEFAULT 0,
      xml_path TEXT,
      danfe_path TEXT,
      motivo_erro TEXT,
      criado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (processo_id, tipo)
    );

    CREATE TABLE IF NOT EXISTS fiscal_documento_itens (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      documento_id UUID NOT NULL REFERENCES fiscal_documentos(id) ON DELETE CASCADE,
      produto_id UUID REFERENCES produtos(id) ON DELETE SET NULL,
      descricao TEXT NOT NULL,
      quantidade NUMERIC(12,3) NOT NULL,
      valor_unitario NUMERIC(12,2) NOT NULL,
      subtotal NUMERIC(12,2) NOT NULL,
      ncm TEXT,
      cfop TEXT,
      cst_csosn TEXT,
      dados_fiscais JSONB NOT NULL DEFAULT '{}'::jsonb
    );

    CREATE INDEX IF NOT EXISTS idx_fiscal_documentos_processo_id
      ON fiscal_documentos(processo_id);

    CREATE INDEX IF NOT EXISTS idx_fiscal_documentos_status
      ON fiscal_documentos(status);

    CREATE INDEX IF NOT EXISTS idx_fiscal_documento_itens_documento_id
      ON fiscal_documento_itens(documento_id);
  `);

  ready = true;
}
