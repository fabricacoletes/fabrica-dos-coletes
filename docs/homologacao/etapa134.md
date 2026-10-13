# Etapa 134 — entrada segura da API de status

Pendência: UUID malformado chegavaaoPostgreSQL e campos desconhecidos eram ignorados. Correção: UUID, JSONobjeto, tipos/status/campos conhecidos validados antes de esquema/conexão. Rejeições400 claras, sem SQL; auth401preservada. Status anterior opcional permanece pendência.

Arquivos: lib/process-status-input.ts; app/api/processos/[id]/status/route.ts; app/api/homologacao/testes/producao-status-concorrencia/route.ts; tests/process-status-input.test.cjs. Commit a15806623c7d683ea4ae5941b2d3f711a554abbb, homologacao-isolada. Deployment3c2ab35d-ff74-4eb2-92eb-2dc74f7aa9af SUCCESS/Online1/1; build/types/healthcheck aprovados;Ready195ms. Actions38371150754 success,115/115 testes e contratos de clientes/orçamentos passaram;8novos testes locais passaram, não somados ao contador funcional.

Pós-deploy navegador autenticado:93ampliada34/34HTTP200 recebido2026-10-13T08:45:22.891Z;95regressão20/20HTTP200 recebido2026-10-13T08:45:59.513Z. Todos os relatórios completos lidos. Sem reprovações. Identificadores inválidos,corpos nãoobjetos/status de tipo inválido/campo desconhecido400; dados/histórico preservados; concorrência/recuperação/retrocesso mantidos. Fixtures removidas,flagsOFF; sem pagamentos,produção,estoque,calendário oumensagens; main/produção preservadas.

54/54 nestaexecução; acumulado2557 execuções de asserções(2503+54), inclui reexecuções e não contratos independentes. CI/mocks fora dessecontador. Logs completosCI preservados em evidencias134/ci.log.

Próxima135:Relatórios com datas inválidas podem falhar naUI eAPI devolve erro sem estado claro. Validar limites antes do banco,erro503limpo,interface comerro/carregamento/recuperação e descartarrespostas antigas. Pendem precisão/filtros dos agregados de produtos/financeiro/fiscal, permissões,demaisAPIs/dispositivos/integraçõesexternasdesligadas. Não homologação integral.
