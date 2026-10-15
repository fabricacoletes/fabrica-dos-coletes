# Orçamentos pela interface — 15/10/2026

Branch candidata-producao-segura, HEAD inicial 62e5d79815bf5c8d67c834d08b14f36e168f91d1. Ambiente Railway exclusivo: projeto 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a. Main e produção não alteradas.

## Preparação

Diagnóstico real: processos sem trigger de numeração e sem sequências, dois registros anteriores 990001/990002, dois pagamentos anteriores, nenhum cliente/produto. Criada sequência processos_numero_teste_seq iniciando em 3000, função/trigger BEFORE INSERT para preencher numero quando NULL, índice único e numero NOT NULL. Defaults de valor_pago e status_financeiro ajustados somente no banco temporário. Não é migração de produção.

Fixture de cliente c1300000-0000-4000-8000-000000000001, nome QA_UI_20261015 CLIENTE FICTICIO, sem telefone. Fixture de produto c1300000-0000-4000-8000-000000000002, código9988, nome QA_UI_20261015 PRODUTO FICTICIO, preço100. Vendedor existente teste-isolado. Não se criaram usuários/credenciais nesta etapa.

## Verificações comprovadas

1. Cliente, vendedor e produto fictício selecionáveis no formulário real autenticado.
2. Quantidade2 x preço100 calcula200 na interface.
3. Primeiro POST /api/orcamentos responde201 e gera #3000, total200.
4. Segundo POST responde201 e gera #3001, total100; sequência observada3000/3001.
5. Ambos persistem após recarregar a página.
6. Indicadores exibem2 orçamentos e total300.
7. Status de #3001 alterado para EM_NEGOCIACAO via PATCH200 e preservado após recarregar.
8. Buscar3000 mostra somente #3000; Limpar restaura os dois resultados.
9. SQL verifica dois itens, quantidades2/1, subtotais200/100 e totais correspondentes.
10. SQL verifica dois históricos CRIACAO e um EDICAO, todos com o ID do funcionário autenticado.
11. Nenhum pagamento nos orçamentos novos; hashes dos dois processos e dois pagamentos anteriores preservados após a limpeza.
12. Cliente, produto, dois orçamentos, dois itens, três históricos e manifesto de teste removidos; listagem de Orçamentos volta a vazia; Chave Geral, IA e follow-ups false.

Essas são12 verificações pontuais desta bateria; execuções repetidas de CI não acrescentam cenários distintos. Não somar automaticamente a acumulados históricos de outras branches.

## Limpeza e correção do executor

A primeira limpeza foi revertida integralmente por divergência de comparação: Bun SQL armazenou o baseline como string JSON dentro de JSONB. Diagnóstico confirmou que os hashes originais e atuais eram iguais; a comparação falhava ao acessar propriedades da string. Corrigido o leitor do manifesto para validar e decodificar a string antes da comparação, sem remover a conferência. Nova execução aprovada.

Executor final 68478843-156a-4ef5-9b49-1eb15c9a6293 SUCCESS: UI_ORCAMENTOS_NUMEROS_TOTAIS_STATUS_OK, UI_ORCAMENTOS_ITENS_PERSISTIDOS_OK, UI_ORCAMENTOS_HISTORICO_RESPONSAVEL_OK, LIMPEZA_UI_OK_DADOS_ANTERIORES_PRESERVADOS e AUTOMACOES_DESLIGADAS_E_MANIFESTO_REMOVIDO. Número seguinte3002, sem retroceder ou reutilizar números consumidos pelos testes. Serviço auxiliar descartável deve ser removido ao encerrar.

Scripts desta etapa são Bun, com guardas estritas de projeto/ambiente e transação. O preparador é de execução única: não substitui numeração já configurada. A limpeza aceita somente os IDs e marcadores desta bateria, exige zero recebimentos e hashes prévios idênticos. Não disponibilizam HTTP nem TCP público.

## Limites e próxima etapa

Ainda não foram testados conversão e pagamento manual pela interface nesta bateria, nem PDF, concorrência HTTP, criação de clientes/produtos por seus formulários ou todos os módulos. As fixtures desta bateria foram inseridas por executor interno e os orçamentos foram criados pela interface normal. A numeração já preparada atende somente o banco temporário.

Próximo passo: preparar nova fixture independente e validar Aprovar/conversão, preservação do número e pagamento manual, corrigindo dependências faltantes de Vendas/Financeiro no ambiente isolado. Backups/restauração e promoção de produção permanecem bloqueados.
