# Etapa 99 — criação de orçamento versus exclusão de cliente

Código 5124b276dde9bc9751fbdb6401534f567e123189; deploy b893fe9e-60cd-48a0-bc89-55a6630b2dfe observado SUCCESS/Online, uma réplica ativa. Executada na homologação isolada em 12/10/2026.

28/28 verificações executadas após deployment: automações desligadas no início; seis rodadas com quatro verificações cada (compatibilidade dos status HTTP, ausência de órfão/duplicação, atomicidade de itens/histórico, ausência de pagamentos/alteração financeira); limpeza de todos os orçamentos e clientes próprios; automações desligadas ao final. Relatório completo lido. Nenhuma falha funcional observada nessa bateria.

O escalonamento decide o vencedor; alternar a ordem de disparo não garante ambas as ordens de commit. Essa bateria não usa barreiras determinísticas. Os 24 resultados das rodadas são verificações executadas de quatro contratos repetidos sob concorrência, não 24 contratos diferentes. Acumulado de asserções de baterias, sem somar reexecuções: histórico informado 1.669 + 10 etapa98 + 28 etapa99 = 1.707. Esse número não prova 1.707 contratos sem sobreposição.

O tsc direcionado da nova rota/painel passou. Build completo no Railway terminou; warnings observados: jose CompressionStream/DecompressionStream no Edge Runtime e CSS autoprefixer sobre align/end. Não foram tratados como falhas funcionais ou certificados como inofensivos. Build local completo indisponível: cópia recuperada é parcial e possui módulos ausentes; falha preservada em evidências locais da etapa100.

Não houve alteração de main/produção, envio de mensagens, pagamento ou ativação de automações. Próxima pendência identificada no código: PATCH de Cliente faz pré-consulta e duas gravações sem verificar rowCount; exclusão entre consulta/gravação pode retornar falso sucesso. PUT/PATCH/DELETE não limitam espera por bloqueio. Etapa100 corrige e verifica esses casos.
