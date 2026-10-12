# Etapa115 — PDF de múltiplas páginas e texto longo

Preparação: GET /api/homologacao/pdf-multipagina?cenario=80|500|texto gera dados sintéticos em memória com renderer real. Exige sessão e IDs fixos da homologação; nenhum cadastro, pagamento, conversa, estoque ou calendário gravado. Cenário80/500: marcadores por item,quantidade1,preço20,desconto2,subtotal18,desconto geral3. Cenáriotexto: descrição com4096X consecutivos. Esperado total1437/8997/15 respectivamente.

6testes locais de autenticação,isolamento,cenário e argumentos passaram; renderer simulado,sem alegar PDF executado. Próximo: esperarSUCCESS/live,baixar cada PDF,extrair texto,conferir marcadores/totais/metadados,páginas e layout; preservar falhas antes de corrigir. Não aprovado nesta preparação.

## Primeira execução implantada: falha visual

Commit15358711f7d57a987d803b8dd595860ddfbf2e77; deployb8c56c47-91d6-47db-befe-cbbf37eaaa23 SUCCESS,Actions38296952997success.71testes locais,TypeScript e build local completos passaram; mocksClientes6+4 eOrçamentos19passaram,sem somar acumulado.

PDF80 abriu6páginas,PDF500 abriu29páginas,PDFtexto abriu1página. Cenáriotexto4096X fez tabela crescer horizontalmente e sumirem as colunas quantitativas/monetárias. Falha preservada em evidencias115/texto-antes.jpg; etapa não aprovada. Download80 retornou caminho inexistente nos dois ambientesapós5s: ENOENT. Extração não executada. Não confundir retorno do download com arquivo disponível.

Correção preparada: overflow-wrap:anywhere no corpo,table-layout:fixed em produtos,thead repetido ebreak-inside:avoid porlinha.12testes direcionados locais passaram; ainda exige novoPDF real,inspeção de texto e páginas. Não houve escrita no banco,mensagem,pagamento ou ativação de automações nestaQA. Acumulado2090inalterado.

## PDF corrigido: conteúdo integral, paginação ainda ajustada

Commit52b8410c8833496c2452ccd6530ee7358759fd97; deploymentfd56ad88-8be0-402a-8b0c-c5d600eb3e26SUCCESS/Online,1/1réplica,zero crashed,Actions38297629261success.72testesNode eTypeScript locais passaram. Download diretoattachment funcionou,arquivos disponíveis. pdftotext confirmou80/80 e500/500marcadores iniciais e finais,totais1437 e8997,marcadorfinaldo documento. Texto contém4096X,marcadoresinício/fim,total15;6/29/3páginas respectivamente. PDFs eJSON preservados como intermediario-*.

Inspeção detectouespaço excessivo na primeira página do cenário4096:break-inside:avoid deslocou linha maiorque1página. Ajuste adicional:linhascomtexto>1000caracteres podem ser divididas e alinham valoresao topo.13testesdirecionados locais passaram;novoPDFreal ainda pendente. Não declarar115 integralmente aprovada nem acrescentar asserções ao2090 neste checkpoint.

## Resultado final aprovado no escopo dos três cenários

Códigof12f2735c219b9094170cca7880829283f96eaeb; deployment67e1122b-ffd8-4796-825c-0f3988c9d1f1SUCCESS/Online,1/1réplica e0crashed. PDFs80/500/texto baixados viaattachment após deploy. pdftotext e pdfinfo executados:80/80 e500/500marcadores iniciais/finais,total1437/8997;texto4096X integral,total15,início/fim preservados;metadados com títulos corretos.6/29/2páginas. pdfplumber encontrou0caracteres fora dos limites em todasas37páginas. Poppler renderizou todas;montagens inspecionadas,cabeçalho dosprodutos repetido,colunas legíveis,notas mantidas inteiras,cenário longo sem página inicial quase vazia. Detalhes ePDFs finais em evidencias115.

Limites:montagem500 é inspeção estrutural,não leitura visual ampliada de todosos500itens;integridade textual medida separadamente por marcadores. Não certifica todosos formatos de dados,valores extremos,quantidades fracionárias ou impressão física. Cenários sintéticossem banco;auditoria18 pós-código6/6 confirmouflagsdesligadas,bancoisolado ewebhookbloqueado.72testes locais anteriores e13direcionados pós-paginação passaram;TypeScriptpós-paginação passou. BuildRailway completo passou. Reexecuções/QA não adicionadas aoacumuladodocumental2090.

Próxima116:versãoobrigatória e espera limitada noPUTda empresa,telaDadosda empresa e corridasSQL em fixture exclusiva. Sistema permaneceemhomologação;main/produção preservadas.
