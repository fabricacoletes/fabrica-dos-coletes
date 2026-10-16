-- SOMENTE LEITURA: executar exclusivamente no PostgreSQL de homologação.
-- Nenhuma instrução abaixo altera tabelas ou registros.
SELECT current_database() AS banco, current_schema() AS esquema,
       current_user AS usuario, now() AS verificado_em;
SELECT table_name, column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema=current_schema()
   AND table_name IN ('pagamentos','processos')
   AND column_name IN ('id','processo_id','registrado_por','valor','solicitacao_id','solicitacao_hash','valor_pago','valor_total')
 ORDER BY table_name,column_name;
SELECT indexname, indexdef
  FROM pg_indexes
 WHERE schemaname=current_schema() AND tablename='pagamentos'
 ORDER BY indexname;
SELECT
  COUNT(*) AS total_pagamentos,
  COUNT(*) FILTER (WHERE valor IS NULL OR valor<0) AS valores_invalidos
 FROM pagamentos;
-- Inspecionar o resultado antes de aplicar o arquivo 20261014-pagamentos-idempotencia.sql.
