# Etapa139 — Totais completos de vendas — concluída
Os indicadores eram calculados sobre a lista LIMIT1000. Agora o agregado SQL considera todos os processos válidos no período, separado da lista; a tela usa o resumo e informa que oCSV exporta a listagem limitada.
Arquivos:lib/report-sales-query.ts;app/api/relatorios/route.ts;app/relatorios/page.tsx;app/api/homologacao/testes/relatorios-vendas-totais/route.ts;app/homologacao/page.tsx;tests/report-period.test.cjs.
Commit de código792c9b09762b8e0eb866142b7bfa75f6c834671c;checkpoint779deaa98b15e8d35f306f8060dc4563e987ccaf;branchhomologacao-isolada. HEAD conferido na retomada, sem alteração concorrente.
Deploymentec9f5819-9090-4074-827e-01091ee6b2b7SUCCESS;web/PostgreSQLONLINE1/1,healthcheck/api/healthsucceeded,Ready363ms;compilação/tipos/73páginas aprovados. CI38423315025job115386057442:125/125,zero falhas;dez testes locais e sintaxe dos arquivos passaram, fora da contagem funcional.
## Resultados reais após deploy
Navegador autenticado,sem novo usuário ou desvio de autenticação:139=25/25HTTP200 em2026-10-13T19:30:02.110Z;regressão135=31/31HTTP200 em19:30:08.045Z. Relatórios completos lidos;zero falhas funcionais.
Maisdemil:1010processos/1008vendas,111.06vendido/60.58recebido,listagem1000ordenada;semfiltros1011/1009,311.06/160.58;período seguinte1/1,200/100;período vaziozero.
Três tabelasTEMP privadas confirmadas antes de inserir,rollback removeu integralmente fixtures;hashdosprocessos públicos intacto. AutomaçõesChaveGeral/fluxoIA/followupsOFF antes/depois.
Tela/relatorioscarregousem erro, KPIszero no período01–13/10;aviso lista/CSV visível. CSVde vendas efetivamente baixado,BOM/cabeçalho11colunas,zero registros como tela. Não certificaUIcom1000fixturesTEMP,exportação total ou snapshotcomum;fixturesSQL não sãoGETHTTP comessesdados.
Novas56execuçõesfuncionais:2751→2807,incluindo reexecuções e baseline2157informado. CI/local/manuais/fixturespreparadas excluídos.
## Falhas corrigidas e limites
Work desconectou durante primeira tentativa:environment_offline;nenhumteste foi contado nessa tentativa. Na retomada reconectou, sessão preservada, testes executados.
Build intermediário10f9d223FAILED:arquivos.ts de preparação emdocs entraram noTypeScript comimportausente. Corrigidos para.txt em779deaa9;buildfinal aprovou. Falha permanece histórica no Railway, não falha do deployment ativo.
Nenhum dado de produção/main/infraestrutura de produção alterado;sem mensagens reais, pagamentos reais ou NF-e.
Próxima140: integrar/testar CRUDProdutos comfixtures próprias; depois concorrência de edição/vínculos eUI. Permanecem snapshot/discountprodutos/100grupos,cartão,Vendas/Produçãoconcorrênciamandatória,UI92,provedorfiscal,demaismódulos/mobile/permissões. ERP não certificado para produção.
