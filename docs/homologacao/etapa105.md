# Etapa105 — candidata: edição de orçamento com versão

Baseb383ad39a433d87082e4dc8001e07d8b5c35ec93. GET expõe versão opaca do registro; editor real envia a versão no PUT. Dentro da transação e após FOR UPDATE, versão diferente retorna409 antes de alterar processo,cliente,itens ou histórico. Versão malformada400 antes do banco. Versão opcional para clientesAPI antigos: não certifica proteção de quem omite a versão. PATCH de status modifica a versão.

Tsc e build completos passaram;38/38 testesNode de regressão e19checks locais handlers/mocks passaram. Não somados ao acumulado1914. BateriaHTTP105 preparada para3corridas, versão inválida, preservação do vencedor, histórico único, rejeição de editor antigo, PATCH, nova leitura e limpeza. Execução real pendente.

Regressão103 após104 lida112/112; fixtures removidas e flags desligadas. Relatório104 e resultado bruto preservados neste commit. Main/produção sem alterações. Limitações: duas abasUI, API sem versão, concorrência de cadastroCliente, aprovação e snapshotPDF ainda pendentes.
