# Etapa115 — PDF de múltiplas páginas e texto longo

Preparação: GET /api/homologacao/pdf-multipagina?cenario=80|500|texto gera dados sintéticos em memória com renderer real. Exige sessão e IDs fixos da homologação; nenhum cadastro, pagamento, conversa, estoque ou calendário gravado. Cenário80/500: marcadores por item,quantidade1,preço20,desconto2,subtotal18,desconto geral3. Cenáriotexto: descrição com4096X consecutivos. Esperado total1437/8997/15 respectivamente.

6testes locais de autenticação,isolamento,cenário e argumentos passaram; renderer simulado,sem alegar PDF executado. Próximo: esperarSUCCESS/live,baixar cada PDF,extrair texto,conferir marcadores/totais/metadados,páginas e layout; preservar falhas antes de corrigir. Não aprovado nesta preparação.
