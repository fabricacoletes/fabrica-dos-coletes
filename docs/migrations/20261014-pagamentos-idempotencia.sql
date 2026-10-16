-- MIGRACAO MANUAL — NÃO EXECUTAR AUTOMATICAMENTE EM PRODUÇÃO
-- Exige revisão de schema, janela controlada e recuperação comprovada.
BEGIN;
ALTER TABLE pagamentos ADD COLUMN IF NOT EXISTS solicitacao_id uuid;
ALTER TABLE pagamentos ADD COLUMN IF NOT EXISTS solicitacao_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_solicitacao_unica
  ON pagamentos(processo_id, solicitacao_id)
  WHERE solicitacao_id IS NOT NULL;
COMMIT;
-- Verificação somente leitura:
-- SELECT column_name FROM information_schema.columns
-- WHERE table_schema=current_schema() AND table_name='pagamentos'
-- AND column_name IN ('solicitacao_id','solicitacao_hash');
-- SELECT indexname FROM pg_indexes WHERE schemaname=current_schema()
-- AND tablename='pagamentos' AND indexname='pagamentos_solicitacao_unica';
