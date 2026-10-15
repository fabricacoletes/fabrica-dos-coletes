# Fluxo comercial e financeiro — 15/10/2026

Escopo exclusivo: branch candidata-producao-segura; projeto Railway 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a, web fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c. Main/produção e pagamentos reais não alterados.

## Correção encontrada

A conversão #3002 retornou200, mas Vendas não exibia dados porque seu carregamento também consultava Vendedores e Produtos. API Vendedores falhava por colunas ausentes no banco temporário. API Produtos tentava executar migrarCatalogoProdutos20261005 durante GET, uma migração que exclui/inativa produtos e substitui o catálogo. Ela falhou antes de alterar o produto fictício devido à ausência de movimentacoes_estoque.

Commit aeb5685d861cc30ffbb82d4d9b66b0f56fb0bdd1 remove a execução automática dessa migração no GET; o arquivo da migração permanece para eventual execução administrativa explícita, sem novo endpoint. Acrescentado teste real scripts/testar-catalogo-get-postgres.mjs ao CI: duas leituras do handler real preservam produto, preço, atividade e vínculo de item; nenhuma substituição do catálogo executada. Teste aprovado com PostgreSQL16 e schema próprio removido. Deploy a030a61f-e49b-4d99-9d83-e78e5ca11826 SUCCESS e CI build/migration SUCCESS.

Banco temporário: completadas colunas de telefone/email do cliente, colunas de contato/metadados do vendedor, e DEFAULT gen_random_uuid() de pagamentos.id. Isso não é migração aplicada em produção.

## Bateria pela interface —16 verificações pontuais

1. Criados pela interface orçamentos fictícios #3002/#3003, total100 cada, usando cliente/produto identificáveis, sem telefone.
2. Aprovação PIX conserva processo e número #3002 ao converter em venda.
3. Aprovação cartão em3x conserva #3003.
4. Ambas as aprovações deixam valor pago0 e statusPENDENTE, sem recebimento automático.
5. Registrar Pagamento fica desabilitado enquanto a conferência manual não é marcada.
6. PIX101 em saldo100 rejeitado sem recebimento.
7. PIX60 resulta PARCIAL, pago60, saldo40.
8. PIX41 em saldo40 rejeitado sem alterar os recebimentos.
9. PIX40 quita #3002: pago100, saldo0, PAGO.
10. Cartão no formulário oferece somente1x,2x,3x.
11. Cartão100 em3x registrado somente após conferência e quita #3003.
12. Histórico de pagamentos mostra valores/parcelas e funcionário Teste Automatizado.
13. Contas a Receber mostra #3002/#3003 com valor100, recebido100, saldo0 e Pago.
14. Conferência SQL comprova2 itens preservados,2 CRIACAO e2 CONVERSAO, e somente3 recebimentos (60,40,100), com responsável e solicitacao_id/hash.
15. Limpeza remove3 pagamentos fictícios,2 vendas,2 itens,4 históricos,cliente,produto e manifesto; hashes completos dos2 processos e2 pagamentos anteriores idênticos.
16. Chave Geral, IA e follow-ups confirmados false; nenhum envio externo, repasse real, pagamento real ou arquivo de comprovante criado.

HTTPs de criação/aprovação e recebimentos conferidos pelos logs e estados visíveis. Dados fictícios c1320000-0000-4000-8000-000000000001 (cliente), c1320000-0000-4000-8000-000000000002 (produto9987). Nenhum cadastro real foi utilizado. O cliente foi normalizado pela aplicação para Qa Fin Cliente Ficticio.

Executor final de conferência e limpeza 740a6cf7-c280-4c49-a32d-331bec4ed954 SUCCESS: FIN_UI_CONVERSAO_NUMEROS_SALDOS_OK, FIN_UI_LEDGER_60_40_CARTAO_3X_RESPONSAVEL_OK, FIN_UI_HISTORICO_E_ITENS_PRESERVADOS_OK, FIN_UI_LIMPEZA_COMPLETA_DADOS_PREVIOS_IDENTICOS_AUTOMACOES_OFF.

## Idempotência e concorrência do handler real

Commit42924faceaf621288ca62ae95942cc417883c7f9 amplia scripts/testar-conversao-postgres.mjs de27 para34 cenários, com7 novos casos do POST real app/api/processos/[id]/pagamentos/route.ts:
- exige conferência manual;
- grava ledger e saldo em transação real;
- reenvio da mesma solicitação retorna ja_registrado sem duplicar;
- mesma solicitação com valor diferente rejeitada sem efeitos;
- duas solicitações idênticas simultâneas geram um único recebimento;
- solicitações diferentes simultâneas60+60 em saldo100 aceitam somente uma;
- cartão4x rejeitado sem efeitos.

Executa função, helper de idempotência e PostgreSQL reais; somente sessão fictícia de CI e acesso a arquivos bloqueado. Não certifica rede HTTP, login ou middleware nesses7 casos. As interações anteriores na interface usam autenticação normal real. Nenhum acesso alternativo implantado.

Runs38718090870 e38718095266 SUCCESS. Job migration116365605259 registra34 cenários aprovados, limpeza de schemas e novo teste de catálogo aprovado; build116365604897 SUCCESS. Deployment9687142d-4a65-4c6d-902a-b70ce2a87be5 SUCCESS. Não contar repetições de CI como novos cenários distintos.

## Pendências

Esta bateria cobre conversão sem pagamento anterior, PIX60/40, cartão3x, excedentes, responsável, integração com Contas a Receber, idempotência e concorrência do handler. Conversões com recebimentos anteriores passaram no teste PostgreSQL da função real, ainda sem repetição pela interface. Permanecem para etapas específicas: comprovantes/PDF e persistência de arquivos, concorrência com sessões HTTP distintas, entradas negociadas pela interface, cancelamentos/estornos e produção/entrega/estoque. Não declarar o ERP completamente homologado.

Próxima etapa: bloqueios financeiros da produção e entrega, utilizando novas fixtures independentes. Backup restaurável, ensaio de restauração e autorização específica para main/produção continuam obrigatórios antes do uso real.
