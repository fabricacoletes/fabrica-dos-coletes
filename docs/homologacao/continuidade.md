# Etapa 137 — caixa dos Relatórios respeita período

Pendência: entradas/saídas ignoravam início/fim. Correção: consulta compartilhada aplica parâmetros aos timestamps de pagamentos/recebimentos e ao dia comercial de repasses de cartão. Mantém cartãoLIQUIDO com valorlíquido eSEPARAR com bruto/taxa, além do legado sem novos campos.

Arquivos: lib/report-finance-query.ts; app/api/relatorios/route.ts; app/api/homologacao/testes/relatorios-financeiro-periodo/route.ts; app/homologacao/page.tsx; tests/report-period.test.cjs.
Commit95f1a5cd13cfa3d6d45fb4eb2ef7395a3b6a1d89, homologacao-isolada. Deployment3ab6571e-4786-483c-8de8-5caee1f5ffe9 SUCCESS/Online; aplicação/PostgreSQL1/1. Build/types/healthcheck aprovados, Ready250ms. Actions38415883087 success125/125;10testes locais de períodos passaram. Npmci reportou0vulnerabilidades, com avisos de dependências deprecadas; não representa auditoria final de segurança.

Bateria137 acionada no navegador autenticado:19/19HTTP200 recebido2026-10-13T14:52:11.394Z, relatório completo lido. FunçãoSQL real usada pelaAPI executada em quatro tabelasTEMP da mesma conexão, com namespace confirmado antes de inserir. Dia selecionado entradas3,14/saídas0,04;anterior14/4;posterior140/40;vazio0/0;sem filtros157,14/44,04;somenteinício140/40;somentefim14/4. PIX,recebimentos,cartão líquido/separado/legado e centavos reconciliados.

Rollback removeu tabelas/lançamentos temporários. Hashes das quatro razões públicas intactos. Sem cliente/pedido/pagamento definitivo criado; nenhum endpoint de pagamento, banco,provedor oumensagem chamado. Chave Geral/IA/follow-upsOFF; main/produção intactas.

RegressãoHTTP135:31/31HTTP200 recebido2026-10-13T14:54:04.702Z, relatório completo lido, hashespreservados. Total50/50 nestaetapa. Acumulado2687 execuções de asserções(2637+19+31), inclui reexecuções e não contratos independentes;CI/manuais fora do contador.

Limitação: estas quantias foram conferidas emSQLTEMP, não exibidas peloGET HTTP ou pelaUI do caixa. Snapshot entre seis consultas, desempenho e precisão geral de todos os relatórios permanecem pendentes. Próxima138:resumo fiscal ignora período; contar estados fictícios emTEMP e verificarrollback/hash, sem emitirNF-e. Conector fiscal atual éGENERIC e não implementa transmissão/cancelamento; emissão real não está operacional nem aprovada. Demais módulos/permissões/dispositivos/integraçõesexternasOFF ainda exigem matriz final.
