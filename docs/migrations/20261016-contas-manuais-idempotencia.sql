-- Apenas adições; registros existentes mantêm solicitacao_id NULL.
ALTER TABLE contas_pagar ADD COLUMN IF NOT EXISTS atualizado_em timestamptz;
ALTER TABLE contas_receber ADD COLUMN IF NOT EXISTS atualizado_em timestamptz;
ALTER TABLE pagamentos_contas_pagar ADD COLUMN IF NOT EXISTS solicitacao_id uuid;
ALTER TABLE pagamentos_contas_pagar ADD COLUMN IF NOT EXISTS solicitacao_hash text;
ALTER TABLE recebimentos_manuais ADD COLUMN IF NOT EXISTS solicitacao_id uuid;
ALTER TABLE recebimentos_manuais ADD COLUMN IF NOT EXISTS solicitacao_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_contas_pagar_solicitacao_unica ON pagamentos_contas_pagar(conta_pagar_id,solicitacao_id) WHERE solicitacao_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS recebimentos_manuais_solicitacao_unica ON recebimentos_manuais(conta_receber_id,solicitacao_id) WHERE solicitacao_id IS NOT NULL;
