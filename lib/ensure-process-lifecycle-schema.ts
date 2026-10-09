import { db } from "@/lib/db";

let ready=false;

export async function ensureProcessLifecycleSchema(){
  if(ready)return;

  await db.query(`
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS valor_pago NUMERIC(12,2) NOT NULL DEFAULT 0;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS percentual_entrada_acordado NUMERIC(5,2) NOT NULL DEFAULT 60;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS status_financeiro TEXT NOT NULL DEFAULT 'PENDENTE';
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS forma_pagamento TEXT;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS parcelas_cartao INTEGER;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS reposicao BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS estoque_baixado_em TIMESTAMPTZ;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS liberacao_financeira_manual BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS liberacao_financeira_motivo TEXT;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS liberacao_financeira_por UUID REFERENCES vendedores(id) ON DELETE SET NULL;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS liberacao_financeira_em TIMESTAMPTZ;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS data_aprovacao_layout TIMESTAMPTZ;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS data_inicio_producao TIMESTAMPTZ;
    ALTER TABLE processos ADD COLUMN IF NOT EXISTS layout_aprovado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL;
  `);

  ready=true;
}
