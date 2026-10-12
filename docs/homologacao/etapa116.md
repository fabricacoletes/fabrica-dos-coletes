# Etapa116 — dados da empresa: versão e recuperação

Preparação:GET expõeversãoMD5 da linha;PUT exigeversão32hextextual,atualiza comcondição atômica e auditoria;editorobsoleto409,registroausente404,bloqueio/falha503 semSQL,rollbackfalho descarta conexão. Transação limita bloqueio3s/comando10s. ChamadoresdoPUTdevem carregarGET e enviarversao;escritaHTTP antiga semversão agora400. Helper interno mantém parâmetro opcional para suítes antigas isoladas;PUTsempre envia versão.

Tela/configuracoes/empresa acrescentada e vinculada às Configurações. Rejeita carga inválida;desabilita salvar semversão ou emrespostaincerta;orienta recarga. Não foi testado salvarcadastro compartilhado. Bateria116 preparada:3corridasSQL em2conexões/tabelaprópria geradaUUID,ediçãoparcial,bloqueio,recuperação,ausente e limpeza. Não grava empresa compartilhada. Ainda nãoexecutada,no aguardo do deploy.

80testesNode locais passaram(incluem10handlermocks daempresa e2barreirasdaQA),TypeScript passou. ContratosClientes6+4/Orçamentos19 foram executados,mocks sembanco. Não somar aoacumuladofuncional2090. Requer conferirCI/build/deploy e testesreais/visual antesdeaprovar.

## SQL real executado:21/21

Commitc6c50c06612bdcb963cb2ad08253f051c8f7e843,deployment64907448-ae1b-4bda-bd4a-e4ad2c028b0aSUCCESS/Online,1/1réplica,Actions38299469149success. Buildlocalcompleto passou. Execução2026-10-12T19:48:34.837Z,fixturehomolog_empresa_116_2cf145c99f59497aa3193803fb917bff. Resultado bruto em evidencias116/resultado-postgresql.json.

21/21 lidas:três corridas em duasconexões distintas,1gravação/1conflito por rodada,vencedor/campos/auditoria preservados;versão antiga não grava;recarga permitelimparemail sem apagaroutroscampos;bloqueio termina55P03sem alteração,reverte e recupera;registroausentefalse;tablefixtureDROPexclusivo confirmado;hash daempresa compartilhada intacto eflagsdesligadas. Semmensagens,pagamentosouprodução. Regressões11044/44e11212/12executadas/lidas,sem duplicarcontador.

TelaDadosdaempresa carregou dados e12campos,botõesRecarregar/Salvar eVoltar.Sem salvarcadastro compartilhado. Screenshot detectoucampossemformatação padrão;classform-gridcorrigida nesta preparação117,requer reinspeção apósdeploy. ProteçãoSQLaprovada dentrodoslimites;PUTsHTTPconcorrentes e duasabasUI continuam pendentes.

Acumulado deasserçõesdebaterias2090+21=2111,nãocontratosindependentes;histórico1669informado nãointegralmente reexecutado. Main/produção preservadas.
