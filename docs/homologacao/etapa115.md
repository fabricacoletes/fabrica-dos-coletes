# Etapa115 — PDF de múltiplas páginas e texto longo

Preparação: GET /api/homologacao/pdf-multipagina?cenario=80|500|texto gera dados sintéticos em memória com renderer real. Exige sessão e IDs fixos da homologação; nenhum cadastro, pagamento, conversa, estoque ou calendário gravado. Cenário80/500: marcadores por item,quantidade1,preço20,desconto2,subtotal18,desconto geral3. Cenáriotexto: descrição com4096X consecutivos. Esperado total1437/8997/15 respectivamente.

6testes locais de autenticação,isolamento,cenário e argumentos passaram; renderer simulado,sem alegar PDF executado. Próximo: esperarSUCCESS/live,baixar cada PDF,extrair texto,conferir marcadores/totais/metadados,páginas e layout; preservar falhas antes de corrigir. Não aprovado nesta preparação.

## Primeira execução implantada: falha visual

Commit15358711f7d57a987d803b8dd595860ddfbf2e77; deployb8c56c47-91d6-47db-befe-cbbf37eaaa23 SUCCESS,Actions38296952997success.71testes locais,TypeScript e build local completos passaram; mocksClientes6+4 eOrçamentos19passaram,sem somar acumulado.

PDF80 abriu6páginas,PDF500 abriu29páginas,PDFtexto abriu1página. Cenáriotexto4096X fez tabela crescer horizontalmente e sumirem as colunas quantitativas/monetárias. Falha preservada em evidencias115/texto-antes.jpg; etapa não aprovada. Download80 retornou caminho inexistente nos dois ambientesapós5s: ENOENT. Extração não executada. Não confundir retorno do download com arquivo disponível.

Correção preparada: overflow-wrap:anywhere no corpo,table-layout:fixed em produtos,thead repetido ebreak-inside:avoid porlinha.12testes direcionados locais passaram; ainda exige novoPDF real,inspeção de texto e páginas. Não houve escrita no banco,mensagem,pagamento ou ativação de automações nestaQA. Acumulado2090inalterado.
