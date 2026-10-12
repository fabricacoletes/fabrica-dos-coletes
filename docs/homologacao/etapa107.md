# Etapa107 — limites de payload

Commit bf6a764b1f81c8218e1189a98daed119800f09d2; deployment d941c1d8-b857-4aff-afa5-4c5d9aa2bdc2 SUCCESS, painel107 carregado após reload.

32/32 verificações reais executadas e relatório completo lido. POST/PUT acima de1MiB retornam413 antes de gravação;500itens aceitos com total5;501 rejeitados. Limites textuais rejeitados preservando processo/itens/histórico. Edição válida após rejeições funciona. Sem pagamento/produção/estoque/calendário, fixtures removidas e flags desligadas.

49/49 testes Node locais antes de publicação, tsc completo sem erro; build Railway aprovado. Regressão106 pós107:38/38, não somada. Acumulado1987+32=2019 asserções funcionais, não contratos independentes. Evidências brutas preservadas. Limitações:proxyRailway,outrasrotas,DoS distribuído e PDF500itens não certificados. Main/produção preservadas.
