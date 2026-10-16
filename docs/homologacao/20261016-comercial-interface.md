# Homologação comercial pela interface — 16/10/2026

Ambiente isolado: projeto 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a, serviço fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c. Main preservada. Dados exclusivamente fictícios.

Preparação de estoque executada após CI aprovado do commit 00f8b5544eb7503b8d307693098123870c6a1829. Deployment de aplicação 500b0f3f-f5a6-4d4a-bdd4-bfb5d7aa3255 SUCCESS. Log FDC_STOCK_SCHEMA_COMMIT confirmou criação somente de estoque e movimentacoes_estoque e preserved=true. Timestamps exigidos pelo calendário preparados. Chave FDC_PREPARE_STOCK_SCHEMA configurada em 0 para próximas inicializações. Nove cenários novos de schema aprovados no job 116949645412; limpeza CI SUCCESS.

Pedido fictício 3005: produto 9985 QA_LOTE_UI_20261016, quantidade 1, total R$100. Entrada simulada R$60 da rodada anterior; nenhum pagamento externo. Interface confirmou estoque inicial 0 e nenhuma movimentação. Avanço para Prensa liberou a produção, saldo passou a -1, uma saída automática de uma unidade, vinculada ao pedido e a Teste Automatizado.

Avanços para Costura e Material em Loja aprovados; nova consulta de estoque preservou -1 e uma movimentação. Entrega com R$40 pendentes foi bloqueada com: O pedido precisa estar totalmente quitado antes da entrega. Registro manual de quitação SIMULADA de R$40 gerou PAGO, saldo zero e dois recebimentos distintos (R$60 e R$40). Interface confirmou posterior status Entregue. Nenhuma mensagem real foi enviada; preparação exigiu flags de automação desligadas.

Falha visual observada: Invalid Date na previsão. Causa no frontend: concatenação T12:00:00 a timestamp já serializado. Correção normaliza dia de calendário antes de comparar e formatar; nove casos locais de regressão aprovados, incluindo DATE, timestamp, offset e dias inválidos. CI/deployment desta correção devem ser verificados nas execuções associadas, sem antecipar aprovação.

Verificação adicional opt-in, somente leitura: scripts/ambiente-isolado/verificar-pedido-3005.mjs valida IDs do ambiente, marcador fictício, ledger, saldo, movimento único, conversão, início de produção e conclusão do calendário. Só executa com FDC_VERIFY_COMMERCIAL_FIXTURE=3005. Resultado real deve ser lido no log FDC_QA_3005_VERIFIED; não inferir aprovação pela existência do script.

Fixtures mantidas identificadas para auditoria. Limpeza do pedido 3005 e do produto 9985 não executada. Backup restaurável e pareamento WhatsApp real continuam pendentes.
