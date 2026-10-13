# Preparação 140 — Produtos — NÃO INTEGRADA
Estes arquivos são candidatos preservados para retomar após ambienteWork reconectar. Não são código ativo. Não houve bateriaHTTP, migração, cadastro, exclusão ou mudança de catálogo.
Origem:HEAD792c9b09762b8e0eb866142b7bfa75f6c834671c. Antes de implementar: completar139 e verificar novoHEAD/alterações concorrentes.
Problemas revistos no código: POST/PUT usam tipo/tecido/publico/manga/ncm/cfop/cst/dados_fiscais ausentes na inicializaçãohomologacao; preçoNOTNULL no esquemaisolado versus formulário vazio; GETisolado oculta códigos4dígitos e não atende suggest; validaçõescoerções, ausência/ID e conflito de código.
Candidatos: parser explícito de14campos/centavos; esquema isolado exato/advisorylock e sem seeds/ativação de automações; GETcom campos deautomação e tipos compatíveis; POSTconflitoúnico; PUTpreserva omitidosvia chavesjsonb,404real; DELETEtransação/bloqueio/FK; payloadUI explícito.
Não chamar ensureProdutoAutomacoesSchema no ramo de homologação: ele insere configurações iniciais ativas por código. Candidato só adiciona colunas, sem alterar ChaveGeral/IA/followups/configurações.
Dez testes locais passaram na primeira preparação. Últimos ajustes SQL/GET/schema/preservação ainda não verificados no build final. Necessário reaplicar/testar com código atualizado; não publicar cegamente.
Falta bateriaHTTPpositiva com produto fictício UUID/marcador próprio; validar leitura, sugestão, criação201, duplicidade409, concorrência201/409, preço/tipos/IDs400preservação, edição200/404, metadados omitidos, inativação e limpeza restrita sem vínculos/estoque/automação. Validar UI e limpeza apóscriação.
Não declarar Produtos aprovado nem aumentar contagem.
