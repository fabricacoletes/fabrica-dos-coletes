import {ensurePaymentMethodsSchema} from "@/lib/ensure-payment-methods-schema";
import { db } from "@/lib/db";

let ready = false;

export async function ensureFinanceSchema() {
  if (ready) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS pagamentos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      processo_id UUID NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
      forma TEXT NOT NULL CHECK (forma IN ('PIX','DINHEIRO','CARTAO','CARTAO_DEBITO')),
      valor NUMERIC(12,2) NOT NULL,
      parcelas INTEGER,
      comprovante_nome TEXT,
      comprovante_path TEXT,
      observacao TEXT,
      registrado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_pagamentos_processo_id
      ON pagamentos(processo_id);

    CREATE INDEX IF NOT EXISTS idx_pagamentos_criado_em
      ON pagamentos(criado_em DESC);

    ALTER TABLE contas_receber ADD COLUMN IF NOT EXISTS origem TEXT DEFAULT 'MANUAL';
    ALTER TABLE contas_receber ADD COLUMN IF NOT EXISTS valor_pago NUMERIC(12,2) DEFAULT 0;
    ALTER TABLE contas_receber ADD COLUMN IF NOT EXISTS observacoes TEXT;
    ALTER TABLE contas_receber ADD COLUMN IF NOT EXISTS cliente_nome_manual TEXT;

    CREATE TABLE IF NOT EXISTS recebimentos_manuais (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conta_receber_id UUID NOT NULL REFERENCES contas_receber(id) ON DELETE CASCADE,
      valor NUMERIC(12,2) NOT NULL,
      observacao TEXT,
      registrado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_recebimentos_manuais_conta_id
      ON recebimentos_manuais(conta_receber_id);

    ALTER TABLE contas_pagar ADD COLUMN IF NOT EXISTS valor_pago NUMERIC(12,2) DEFAULT 0;
    ALTER TABLE contas_pagar ADD COLUMN IF NOT EXISTS observacoes TEXT;

    CREATE TABLE IF NOT EXISTS pagamentos_contas_pagar (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conta_pagar_id UUID NOT NULL REFERENCES contas_pagar(id) ON DELETE CASCADE,
      valor NUMERIC(12,2) NOT NULL,
      observacao TEXT,
      registrado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_pagamentos_contas_pagar_conta_id
      ON pagamentos_contas_pagar(conta_pagar_id);

    CREATE TABLE IF NOT EXISTS repasses_cartao (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      processo_id UUID REFERENCES processos(id) ON DELETE SET NULL,
      valor NUMERIC(12,2) NOT NULL,
      data_repasse DATE NOT NULL,
      observacao TEXT,
      registrado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_repasses_cartao_processo_id
      ON repasses_cartao(processo_id);

    CREATE INDEX IF NOT EXISTS idx_repasses_cartao_data_repasse
      ON repasses_cartao(data_repasse);

    ALTER TABLE repasses_cartao ADD COLUMN IF NOT EXISTS valor_bruto NUMERIC(12,2);
    ALTER TABLE repasses_cartao ADD COLUMN IF NOT EXISTS valor_liquido NUMERIC(12,2);
    ALTER TABLE repasses_cartao ADD COLUMN IF NOT EXISTS taxa NUMERIC(12,2) DEFAULT 0;
    ALTER TABLE repasses_cartao ADD COLUMN IF NOT EXISTS modo_taxa TEXT DEFAULT 'LIQUIDO';

    ALTER TABLE repasses_cartao ADD COLUMN IF NOT EXISTS solicitacao_id UUID;
    ALTER TABLE repasses_cartao ADD COLUMN IF NOT EXISTS solicitacao_hash TEXT;
    ALTER TABLE repasses_cartao ADD COLUMN IF NOT EXISTS solicitacao_resultado JSONB;
    CREATE UNIQUE INDEX IF NOT EXISTS repasses_cartao_solicitacao_unica
      ON repasses_cartao(processo_id,solicitacao_id) WHERE solicitacao_id IS NOT NULL;

    UPDATE repasses_cartao
       SET valor_bruto = COALESCE(valor_bruto, valor),
           valor_liquido = COALESCE(valor_liquido, valor),
           taxa = COALESCE(taxa, 0),
           modo_taxa = COALESCE(modo_taxa, 'LIQUIDO')
     WHERE valor_bruto IS NULL
        OR valor_liquido IS NULL
        OR taxa IS NULL
        OR modo_taxa IS NULL;
  `);

  await ensurePaymentMethodsSchema();
  ready = true;
}
