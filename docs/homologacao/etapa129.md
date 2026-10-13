# Etapa 129 — Orçamentos: execução autenticada

Código validado: 9b9b95c995df7bf1dea0f802b5f24b7d14122dff, branch homologacao-isolada. Deployment 9b591476-2f42-407e-9a27-60062e2983b8: SUCCESS; aplicação e PostgreSQL Online, 1/1 réplica cada. Build Railway e healthcheck [1/1] aprovados; servidor Ready in 333ms.

Baterias acionadas no navegador ChatGPT Work, /homologacao, usando sessão autenticada existente. Não foi necessário login alternativo. Relatórios completos expandidos, lidos e confrontados com logs.

105: 56/56, HTTP200, recebido 2026-10-13T08:14:11.439Z. Três corridas PUT com exatamente200/409; versões ausentes/inválidas rejeitadas; status/vendedor PATCH obsoletos409; campos desconhecidos400; recuperação após leitura atual; itens, valores e histórico preservados. Fixture HOMOLOG_API105:5260e36a-8e6a-45db-bb41-6d01fade1fe1: cliente e orçamentos removidos. Sem pagamentos/estoque/produção/calendário.

107: 34/34, HTTP200, recebido2026-10-13T08:14:43.562Z. Exatamente500 itens aceitos,501 rejeitados; limites textuais; POST/PUT/PATCH UTF8 acima1MB413; rejeições sem gravação; edição válida após rejeições. Fixture HOMOLOG_API107:4e0ae244-a249-4bdd-9667-c29c55b2593d: cliente e orçamentos removidos. Sem pagamentos/estoque/produção/calendário.

Total desta execução90/90; nenhuma reprovação. Sem correção de código necessária. Acumulado de execuções documentadas2247 (=2157+90), inclui reexecuções e não representa contratos independentes. Chave Geral, IA e follow-ups OFF no início/fim de ambas as baterias. Produção/main não alteradas.

Arquivos deste registro: etapa129.md; evidencias129/bateria105.json; evidencias129/bateria107.json; evidencias129/railway.json; continuidade.md. Commit documental identificado pelo histórico Git deste arquivo.

Limitações: HTTP internos autenticados, não certifica proxy externo, duas abas visuais atualizadas, corrida de aprovação, rate limit distribuído ou homologação integral. Próxima etapa130: regressões autenticadas de proteção de venda e snapshot de orçamento, seguidas de interface concorrente e matriz dos demais módulos.
