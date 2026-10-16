# Bloqueios financeiros de produção e entrega — 15/10/2026

Etapa seguinte ao fluxo comercial e financeiro de interface. Escopo exclusivo: candidata-producao-segura e projeto temporário 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a. Main preservada em e7d218a38fe06f1277846f5c4736037695b88394.

## Falha reproduzida e correção

Commit de reprodução: 9cfab77eae10218dbd088ba2dc2c9c04e6cd4da8.
Run 38719666758, job migration 116370829187: 13 cenários passaram; o cenário de cabeçalho pago em 60 com histórico vazio falhou com “Missing expected rejection”. A função real liberava produção com valor_pago sem confrontá-lo com pagamentos. A limpeza do schema foi confirmada mesmo com falha.

Correção: 55c8ca3ab532b0e217d045b4bd35cdb04a00cf8e. lib/production-start.ts agora compara o resumo com SUM dos recebimentos sob a trava do pedido, rejeita divergência e recebimentos incompatíveis com o total. Não reconcilia registros silenciosamente. Erro de gravação do histórico passa ao chamador para rollback, sem catch vazio.

Arquivos: lib/production-start.ts, scripts/testar-producao-postgres.mjs, .github/workflows/candidata-build.yml e este relatório. Nenhuma migração Railway executada.

## Resultados executados

Runs 38719846109 e 38719851561: build e migration SUCCESS.
Job migration 116371417762: PRODUCAO_POSTGRES_REAL: 19 cenários aprovados; PRODUCAO_POSTGRES_LIMPEZA: SUCCESS.

1. PIX sem entrada bloqueado.
2. PIX 59,99% bloqueado.
3. PIX 60% libera e repetição não duplica estoque/calendário/histórico.
4. Entrada negociada abaixo de 30 bloqueada.
5. Entrada negociada de 30 aceita com recebimento correspondente.
6. Exceção manual sem recebimento bloqueada.
7. Exceção manual PIX com recebimento aceita.
8. Cartão parcial bloqueado mesmo com flag de exceção PIX.
9. Cartão quitado libera.
10. Reposição parcial bloqueada mesmo com exceção.
11. Reposição quitada libera.
12. Estoque insuficiente reverte todos os efeitos.
13. Duas liberações simultâneas geram uma saída, um evento e um histórico.
14. Cabeçalho pago sem recebimento bloqueado sem efeitos.
15. Recebimento superior ao total bloqueado.
16. Falha SQL injetada no histórico propaga erro e reverte estoque, status e calendário.
17. Handler real de entrega rejeita pagamento parcial sem efeitos.
18. Handler real rejeita cabeçalho quitado com histórico vazio.
19. Handler real entrega pedido quitado, conclui evento e identifica funcionário.

Regressões: 34 cenários de conversão/recebimentos aprovados; concorrência WhatsApp aprovada; catálogo preservado em duas leituras; índice idempotente validado. Reexecuções não são novos cenários no histórico acumulado.

Método: funções reais de produção, estoque, financeiro e prazo; handler PATCH real de vendas com Request/Response, PostgreSQL 16 efêmero do CI, schema UUID e remoção comprovada. Sessão fictícia e infraestrutura de schema fornecidas somente ao teste de CI. Não equivale a autenticação real, rede HTTP ou homologação da interface. Nenhum endpoint alternativo de acesso criado. Nenhuma mensagem externa enviada.

## Deployment verificado

Deployment de código 2b41f4fb-7705-4342-868e-95cdf7d18507: SUCCESS em 15/10/2026 10:25:17 UTC.
Aplicação e PostgreSQL: Online, 1/1 réplicas cada; nenhum trabalho pendente.
Healthcheck após deploy: HTTP 200, ok=true, database=connected em 10:25:48 UTC.
Build concluiu com avisos preexistentes de jose/Edge Runtime e CSS; não representam testes funcionais aprovados.

## Integridade, automações e limites

Fixtures restritas aos schemas efêmeros do CI, removidas e ausência conferida em pg_namespace; contêiner PostgreSQL encerrado. Nenhuma fixture ou dado financeiro foi criado/alterado no Railway nesta etapa. Nenhuma alteração em produção ou main. Chave Geral, IA e follow-ups não foram modificados; última conferência SQL da etapa anterior indicava os três desligados. Não foi realizada nova leitura SQL dessas flags nesta etapa.

O navegador não estava disponível nas ferramentas desta sessão. Portanto, testes funcionais autenticados após deploy, visualização da produção, negociação pela tela e entrega pela tela continuam pendentes. Healthcheck não substitui esses testes. O banco temporário ainda possui estrutura parcial e não foi declarado completo.

## Próximas pendências

Validar produção/entrega pela interface quando o navegador estiver disponível; testar estornos/cancelamentos e reposição de estoque; anexos/comprovantes e PDFs com persistência; concorrência HTTP entre sessões distintas. Backup restaurável, restauração e requisitos de segurança permanecem gates obrigatórios de produção. Nenhuma promoção para main autorizada por este relatório.

## Complemento — segundo endpoint de entrega

Após os 19 cenários, foi identificado o endpoint app/api/processos/[id]/status/route.ts, que também permite entrega. Teste de reprodução no commit 4fb05827772df5113f2e00a8ffa427262839f534, run 38720349679, job migration 116373083192: os 19 cenários anteriores e a entrega parcial passaram; o pedido com cabeçalho quitado e histórico vazio retornou indevidamente HTTP 200/ENTREGUE, quando esperado HTTP 400. Limpeza confirmada.

Correção adicional neste commit: consultar SUM(pagamentos.valor) sob a trava já existente e rejeitar divergência antes de validar entrega. Sem atualização silenciosa de recebimentos. Três cenários adicionais cobrem este endpoint; bateria completa passa a conter 22 cenários. Resultados de CI e deployment deste complemento precisam ser consultados no commit que contém esta atualização; os estados SUCCESS descritos acima referem-se explicitamente ao commit 55c8ca3, não antecipam a conclusão deste complemento.
