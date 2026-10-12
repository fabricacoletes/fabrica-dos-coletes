# Etapa105 — conflito de edição de orçamento

Commite72bc6b154f40555b4993e8a8668f7000beff226. Deployment51d2a25f-39f3-4402-af40-9514e019b835 observadoSUCCESS, serviço live.35/35 verificaçõesHTTP reais executadas e lidas; resultado bruto em evidencias105/resultado-http.json.

GET retorna versão32caracteres. Cinco versões inválidas retornam400 preservando processo,itens,histórico. Três rodadas de doisPUT concorrentes geram um200 e um409; estado final e itens são do vencedor, uma edição no histórico e versão diferente. Reenvio com versão obsoleta409 não grava. PATCH de status invalida editor antigo; reabrirGET permitePUT atual. API antiga sem versão mantém compatibilidade; essa API não tem proteção contra sobrescrita. Sem pagamentos/produção/estoque/calendário; fixtures removidas; flags desligadas.

Implementação: editor envia versão; comparação dentro de transação apósFOR UPDATE, antes de alterar processo,cliente,itens,histórico. Tsc/build completos e38testesNode de regressão passaram;19checks mocks handlers passaram. Não somados ao acumulado. Regressão104 após105 lida31/31,comPDF real e limpeza; regressão103 após104112/112.

Acumulado funcional1914+35=1949asserções de baterias, reexecuções/mocks excluídos. Não equivale acontratos independentes. Main/produção preservadas. Próxima106 corrige snapshotGET/PDF. Pendentes:duas abasUI,API sem versão,cadastroCliente concorrente,aprovação,PDFvisual/texto e matriz completa.
