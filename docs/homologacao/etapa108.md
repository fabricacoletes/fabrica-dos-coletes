# Etapa108 — conexão após rollback falho

Commit e6d845b00bdcf9ba1c189837e1355f5432bac297; deployment de432821-a00f-4421-a091-3b9ecbb94473 SUCCESS. Painel carregado e bateria8/8 executada e lida. Erro original preservado, conexão PostgreSQL própria descartada, leitura posterior em outro backend, nenhuma conexão descartada idle in transaction; rollback real e pool recuperados; flags desligadas.

Falha de transporte somente injetada noROLLBACK viawrapper; descarte e recuperação reais. Nenhuma interrupção real de rede. Apenas SELECT/transações de leitura, nenhumafixturepersistente/pagamento/mensagem.52/52testesNode ebuildcompleto locais aprovados, excluídos do acumulado.2019+8=2027asserções funcionais, não contratos independentes. Main/produção preservadas.
