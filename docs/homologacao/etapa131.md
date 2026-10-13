# Etapa 131 — tipos, centavos, desconto e PDF

Pendência: baterias103/104 ainda sem versão no PUT. GET explícito antes das edições; corpos nulos/arrays continuam deliberadamente inválidos. Sem alteração das APIs de negócio.

Arquivos: app/api/homologacao/testes/orcamento-itens-centavos/route.ts; orcamento-desconto-pdf/route.ts. Commit e299f443c728eb5972f8aa785f2268d07fb198c7, homologacao-isolada. Deployment c0698794-f896-4796-8da4-9da48c78cb38 SUCCESS/Online1/1; build/types e healthcheck aprovados, Ready286ms. Sintaxe local2rotas válida; avisos jose/Edge/autoprefixer permanecem.

Execuções autenticadas pelo navegador, relatórios completos expandidos e lidos:103=112/112HTTP200 recebido2026-10-13T08:26:24.231Z;104=31/31HTTP200 recebido2026-10-13T08:27:15.466Z. Sem reprovações.103 confirma tipos, referências, rejeições preservando dados, centavos por item, quantidade fracionária e strings monetárias.104 confirma desconto integral/limite, líquido15, leitura legado sem gravação, exigência de salvar legado antes de aprovar, uma conversão com líquido15/desconto3 e PDFHTTP200103508bytes.

143/143; acumulado2457 execuções de asserções (=2314+143), inclui reexecuções, não contratos independentes. Clientes/processos/itens/históricos fictícios removidos; flagsOFF; sem pagamentos, produção, estoque, calendário ou mensagens. main/produção preservadas.

Limitação: assinatura e HTML PDF conferidos, não extração/visual deste PDF; permissões por cargo/catalogação/dispositivos e matriz integral pendentes. Próxima132:duas abas reaisUI109.
