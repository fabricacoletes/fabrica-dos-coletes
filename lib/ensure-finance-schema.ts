import { db } from "@/lib/db";

let ready = false;

export async function ensureFinanceSchema() {
  if (ready) return;

  await db.query(`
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
  `);

  ready = true;
}
