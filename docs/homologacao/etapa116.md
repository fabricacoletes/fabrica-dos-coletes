# Etapa116 — dados da empresa: versão e recuperação

Preparação:GET expõeversãoMD5 da linha;PUT exigeversão32hextextual,atualiza comcondição atômica e auditoria;editorobsoleto409,registroausente404,bloqueio/falha503 semSQL,rollbackfalho descarta conexão. Transação limita bloqueio3s/comando10s. ChamadoresdoPUTdevem carregarGET e enviarversao;escritaHTTP antiga semversão agora400. Helper interno mantém parâmetro opcional para suítes antigas isoladas;PUTsempre envia versão.

Tela/configuracoes/empresa acrescentada e vinculada às Configurações. Rejeita carga inválida;desabilita salvar semversão ou emrespostaincerta;orienta recarga. Não foi testado salvarcadastro compartilhado. Bateria116 preparada:3corridasSQL em2conexões/tabelaprópria geradaUUID,ediçãoparcial,bloqueio,recuperação,ausente e limpeza. Não grava empresa compartilhada. Ainda nãoexecutada,no aguardo do deploy.

80testesNode locais passaram(incluem10handlermocks daempresa e2barreirasdaQA),TypeScript passou. ContratosClientes6+4/Orçamentos19 foram executados,mocks sembanco. Não somar aoacumuladofuncional2090. Requer conferirCI/build/deploy e testesreais/visual antesdeaprovar.
