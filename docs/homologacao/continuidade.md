# Etapa 135 — períodos e recuperação de Relatórios

Pendência: datas vazias/inválidas podiam causar erro na interface ou chegar ao PostgreSQL; respostas de leitura não tinham tratamento claro. A API agora valida limites ISO com fuso, calendário real, duplicidade e ordem antes do esquema/banco, retornando400. Falhas de consulta/esquema retornam503 com mensagem genérica. A interface usa período comercial em America/Bahia, mostra carregamento/erro, oculta dados/exportações inválidos e descarta respostas antigas.

Arquivos modificados: lib/report-period.ts; app/api/relatorios/route.ts; app/relatorios/page.tsx; app/api/homologacao/testes/relatorios-periodo/route.ts; app/homologacao/page.tsx; tests/report-period.test.cjs.
Commit e5f63b1b5fe3b198223530a5eeab45661cc3ab90, branch homologacao-isolada. Deployment2888522a-da6b-4671-bf01-65cd2773ef8a SUCCESS; aplicação/PostgreSQL Online1/1 cada, novamente conferidos na retomada. Build/types e healthcheck aprovados, Ready364ms. Actions38372722582 success,125/125 testes e contratos de handlers;10 testes locais passaram. CI/mocks fora do contador funcional.

Bateria135 acionada no navegador autenticado:31/31, HTTP200, recebido2026-10-13T08:58:47.435Z. Relatório completo lido: sessões ausentes/inválidas401,12períodos inválidos400, leituras válidas200. Hashes de processos,itens,histórico,pagamentos preservados. Sem fixture ou operação comercial criada; nada a limpar; Chave Geral/IA/follow-upsOFF.

Interface: esvaziar data por teclado exibiu “Informe as duas datas válidas do período.”, sem tabelas/KPIs/exportações. Limpar restaurou01/10–13/10 e leitura; CSV de estoque baixado e lido, com3produtos fictícios preexistentes e saldozero. Esses produtos não foram criados nem removidos por esta execução. Evidências:data-vazia.jpg,recuperacao.jpg,estoque.csv. Preenchimento automatizado de date não confirmou período invertido naUI; esse cenário é aprovado naAPI, não contado como teste visual. Falha503 real de rede e corrida determinística da interface não executadas.

Nenhuma reprovação nas31asserções; não houve nova execução da129 na retomada. Acumulado2588 execuções de asserções(2557+31), inclui reexecuções e não contratos independentes. Manuais/CI não somados. main/produção intactas; sem mensagens ou pagamentos reais.

Próxima136: consulta de Produtos vendidos ignora limites do período. Aplicar os mesmos filtros de processo com parâmetros e conferir seis processos fictícios próprios, limites inicial/final, antes/depois, orçamento,cancelado,inativo e limpeza. Permanecem pendentes filtros/precisão financeiro/fiscal, agregados acima do limite de listagem, permissões por cargo, APIs restantes, dispositivos e integrações externas desativadas. Não pronta para produção por este relatório.
