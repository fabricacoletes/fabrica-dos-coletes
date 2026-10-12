# Etapa108 — candidata, conexão após rollback falho

Helper readQuoteSnapshot descarta a conexão com release(true) quando o rollback falha, preservando erro original. Implementação pg-pool instalada confirma remoção quando argumento de release é verdadeiro. Rollback bem sucedido reutiliza conexão.

52/52 testes Node passaram, com3 novos contratos simulados. Tsc completo aprovado. Bateria preparada para conexão PostgreSQL real com wrapper injetando falha apenas noROLLBACK, descarte e recuperação reais e ausência de transação abandonada. Sem interrupção real da rede; somente SELECT/transações de leitura,semfixturespersistentes. Execução implantada pendente, não somada ao2019.

Build completo local terminou com exit0 nesta retomada; warnings existentes preservados em build108.log.
