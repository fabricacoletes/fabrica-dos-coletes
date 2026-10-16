-- DIAGNÓSTICO SOMENTE LEITURA — executar apenas por operador autorizado
-- PostgreSQL de produção: nenhuma alteração e nenhum dado de cliente retornado.
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'processos'
  AND column_name IN ('desconto_total','valor_entrada_acordado','valor_pago','status_financeiro','forma_pagamento','parcelas_cartao','data_aprovacao_layout','data_inicio_producao')
ORDER BY column_name;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema='public'
  AND table_name='pagamentos'
  AND column_name IN ('valor','forma','processo_id','observacao','registrado_por')
ORDER BY column_name;
