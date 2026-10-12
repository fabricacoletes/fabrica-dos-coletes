# Etapa 118 — empresa: HTTP e duas abas

Preparação para testar os handlers HTTP reais de empresa e o formulário sem alterar o cadastro compartilhado. O parâmetro explícito `homologacao=UI118` só funciona na identidade fixa da homologação e usa tabela exclusiva do operador. Sem parâmetro, o caminho normal permanece no cadastro compartilhado. Namespace, marcador de dono e vínculo do operador são verificados; ausência ou identidade divergente bloqueiam, sem fallback.

O controlador cria uma tabela fictícia com UUID, registra a identidade e o hash do cadastro compartilhado, e gera dados sintéticos. As gravações válidas da fixture são contadas na mesma transação. Fluxo: preparar → HTTP → abrir duas abas antes de salvar → A vence → B antiga é rejeitada → recarregar B e salvar recuperado → verificar e limpar somente tabela/vínculo próprios.

A bateria HTTP preparada cobre ausência de sessão, versão inválida, três disputas, rejeição de versão antiga, bloqueio/503, recuperação, 404 após remover a linha própria e restauração para as abas. Ainda não executada. O teste de interface exige duas gravações válidas, campos/auditoria preservados, empresa compartilhada intacta e cleanup.

105 testes Node locais passaram, incluindo barreiras de namespace, dono, isolamento e autenticação. A primeira checagem TypeScript falhou porque a assinatura GET tinha Request opcional, incompatível com os tipos de rotas Next; evidência preservada em `evidencias118/typescript-falha-inicial.log`. Corrigida para Request obrigatório; TypeScript repetido passou. Build local e deploy ainda precisam ser concluídos. Não contar testes HTTP ou UI não executados.

Acumulado documental permanece 2.111 asserções de baterias, não contratos independentes. Main/produção não alteradas; nenhum envio ou pagamento real.

## Execução e resultado

Código `10f889f8a0c911e2918908cd7c228a9a1a7c92c0`; deployment `733eb774-dbe9-468b-80f1-06ee06a118ef` SUCCESS/Online, 1/1 réplica e zero crashed. Actions `38303850929` passou. Build local completo passou.

HTTP **36/36**, recebido em 2026-10-12T20:28:50.011Z. Todas as 22 respostas HTTP foram lidas e interpretadas: GET/PUT sem sessão401; quatro versões inválidas400; três corridas com um200/um409 e vencedor preservado; editor antigo409 sem gravação; bloqueio503 sem SQL exposto; liberação recupera200; registro removido404 sem recriar; fixture restaurada. Empresa compartilhada e flags preservadas.

Duas abas reais: ambas carregaram FICTICIO UI118 antes de salvar. A salvou HOMOLOG_UI118_VENCEDOR; B com versão antiga recebeu conflito explícito e Salvar ficou desabilitado. Recarregar B mostrou VENCEDOR e habilitou salvar; HOMOLOG_UI118_RECUPERADO foi salvo. Verificação final **10/10**, recebida em 2026-10-12T20:33:14.587Z: duas gravações válidas, campos/auditoria preservados, hash compartilhado intacto, DROP exclusivamente da tabela `homolog_empresa_118_489c124036344b9d895b4b30bd6f2bc7` e remoção do vínculo próprio confirmados; flags desligadas. Nenhum pagamento, mensagem ou produção.

Após limpeza, recarregar o editor fictício exibiu Prepare primeiro o cadastro fictício UI118, sem botão Salvar e sem dados compartilhados. O editor normal continuou mostrando FÁBRICA DOS COLETES — HOMOLOGAÇÃO. Evidências HTTP e de cleanup completas em `evidencias118/http-real.json` e `ui-limpeza.json`; captura do conflito em `conflito-duas-abas.jpg`.

Acumulado documental: **2.111 + 36 + 10 = 2.157 asserções de baterias**. Não são contratos independentes; mocks e reexecuções excluídos. Limites: campo Nome fantasia, um viewport e operador nesta interface; falha de rede real e cadastro compartilhado não foram alterados para teste.

Próxima119: rejeitar também seletores fictícios vazios/desconhecidos, que antes eram tratados como ausência de modo. Sem alterações de dados nessa revisão; namespace inválido deve falhar antes de acessar banco. Main/produção preservadas.
