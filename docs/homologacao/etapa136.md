# Etapa 136 — produtos vendidos respeitam período

Pendência: consulta de produtos ignorava início/fim aplicados à lista de processos. Correção: usar os mesmos filtros e parâmetros na soma de quantidade/subtotal, mantendo exclusão de orçamento,cancelado e inativo.

Arquivos: app/api/relatorios/route.ts; app/api/homologacao/testes/relatorios-produtos-periodo/route.ts; app/homologacao/page.tsx.
Commit dd07dce521bdc4ad8f71b7635a42020c71c623c7, homologacao-isolada. Deployment3cf3b7a7-76bc-493b-8a13-1498aeb5d1fc SUCCESS/Online, aplicação/PostgreSQL1/1. Build/types/healthcheck aprovados, Ready231ms. Build instalou dependências e levou mais tempo; nenhum erro terminal. Actions38413318841 success125/125;10testes locais de períodos passaram, separados do contador funcional.

Bateria136 pelo navegador autenticado:18/18HTTP200 recebido2026-10-13T14:33:09.370Z. Seis processos próprios e produtoQA136_9d32e533-4adc-42ab-9aab-e3e3f94d427c, marcadorHOMOLOG_API136:dcbfca16-dee6-49a2-ac1a-4ef5f82812cc. Dia selecionado2/R$20;anterior1/R$7;posterior3/R$30;período vazio sem produto;sem filtros6/R$57. Limite inicial incluído/final excluído; orçamento/cancelado/inativo fora da soma. Relatório completo lido;nenhuma reprovação.

Integridade: leituras não alteraram processos/itens;nenhum pagamento,produção,estoque,eventos,fiscal ouconversa. Cliente/produto/seis processos/itens próprios removidos. FlagsOFF início/fim;main/produção intactas. Histórico2execuções e18/18 restaurados após recarga, screenshotrelatorio.jpg.

Regressão135:31/31HTTP200 recebido2026-10-13T14:34:27.459Z; relatório completo lido, hashes preservados, sem fixtures. Total49/49. Acumulado2637 execuções de asserções(2588+18+31), inclui reexecuções e não contratos independentes; CI/manuais não somados.

Limitações: soma de subtotais por produto não distribui desconto geral; não certifica agregados financeiro/fiscal, snapshot entre as seis consultas, interface com dados operacionais ou escalabilidade. Próxima137:financeiro ainda ignora período. Testar funçãoSQL real em quatro tabelasTEMP, centavos, PIX, recebimentos, cartão líquido/separado/legado, limites e rollback, sem lançar pagamentos definitivos. Matriz/permissões/dispositivos/integraçõesexternasOFF continuam pendentes; não pronta para produção.
