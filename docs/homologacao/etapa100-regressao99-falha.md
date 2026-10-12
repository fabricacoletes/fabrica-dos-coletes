# Regressão99 após correção100 — REPROVADA por limpeza

Commit 30520fec12dea93d3b055777014c3ea806b09109, deploy 7cc3f6c5-9cf8-46b2-ac40-7a3b74c6103a SUCCESS/Online. Etapa100 passou19/19; regressões98=10/10,97=50/50,96=20/20,64=20/20. Bateria99 reexecutada falhou27/28: Todos os clientes próprios removidos = false. Não contabilizada como nova aprovação e não considerada aprovada no commit corrente.

Todas as seis corridas mantiveram as quatro verificações de status, vínculo, itens/histórico e finanças; orçamentos próprios foram removidos; automações continuaram desligadas. Quatro corridas terminaram POST201/DELETE409; duas terminaram POST400/DELETE200. As respostas completas estão em evidencias100/regressao99-falha.json. Isso observa ambas as combinações de resultados nessa execução, mas não é barreira determinística. Os POST400 ainda expuseram texto de erro SQL — correção já preparada para etapa101, ainda não publicada neste commit de limpeza.

Causa da falha: POST de clientes normaliza nome para Cliente Ficticio API99 n; cleanup só aceitava CLIENTE FICTICIO API99. As corridas anteriores haviam passado por exclusão dos clientes, ocultando esse caminho de limpeza quando a criação vence.

Correção do filtro aceita as duas formas, sempre com ID criado na execução e marcador UUID próprio. Recuperação pontual separada: máximo6 clientes criados antes de 2026-10-12T05:50:15Z, marcadoresUUID/nome exatos, inativos, sem contatos e sem processos, contas a receber ou threads. Não limpa fixtures novas ou fora desse contrato. Executar após novo deploy e ler resultado antes de repetir99.

O build local completo já passou após recomposição do repositório; 12 testes existentes locais passaram. Dados financeiros reais, mensagens, main e produção não foram alterados. Fixtures antigas aguardam recuperação controlada; não declarar limpeza global antes de executá-la.
