# Etapa 130 — regressões autenticadas de venda e snapshot

Pendência: roteiros102/106 desatualizados enviavam PUT/PATCH sem versão. Correção: GET explícito da versão atual antes dos cenários válidos e das rejeições de fase/status, sem injeção automática no helper genérico. Arquivos: app/api/homologacao/testes/orcamento-protecao-venda/route.ts e orcamento-leitura-snapshot/route.ts.

Código14a7aa6525159ebd36eb969646adb2c1e8bc3812; branch homologacao-isolada. Deployment9203db74-9b80-4fcc-96cc-46042913f894 SUCCESS/Online1/1; build/types concluídos; healthcheck1/1 aprovado; Ready298ms. Sintaxe local das duas rotas verificada. Avisos de jose/Edge e autoprefixer preservados como pendência, não foram erros de build.

Execuções pelo painel autenticado no navegador:102=29/29HTTP200 recebido2026-10-13T08:21:39.901Z;106=38/38HTTP200 recebido2026-10-13T08:21:59.084Z. Relatórios completos lidos. Sem reprovações.102 confirma bloqueios de conversão/edição/exclusão de vendas, vínculo intacto e edição/exclusão válidas de orçamento.106 confirma REPEATABLE READ com PUT entre consultas,20GET em5rodadas coerentes,rollback/recuperação e PDFHTTP200103150bytes.

Total67/67. Acumulado de execuções documentadas2314 (=2247+67), inclui reexecuções e não contratos independentes. Fixtures de clientes, processos, itens, históricos e conversa própria removidas; sem pagamentos, estoque, produção ou mensagens. Chave Geral/IA/follow-ups OFF no início/fim. main/produção não alteradas.

Limitações: snapshot PDF não intercalado deterministicamente e sem QA visual desta execução; vendas entregues simuladas por SQL, sem certificação de entrega comercial. Etapa131: atualizar explicitamente versões nas regressões103/104 e executar tipos/centavos/desconto/PDF; depois duas abasUI109 e módulos restantes. Não há aprovação integral do ERP.
