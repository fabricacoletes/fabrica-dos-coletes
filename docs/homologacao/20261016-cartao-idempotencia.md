# Homologação de cartão e continuidade — 16/10/2026

Branch: candidata-producao-segura. Main preservada; HEAD de main conferido e7d218a38fe06f1277846f5c4736037695b88394.
Ambiente isolado Railway: projeto 0eca9c65-548e-4363-85eb-4cb19edc7d7a; ambiente aa8a3446-da13-45e0-9f38-886743a0308a; serviço fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c.

Commit 7e2cbd13b79dbe9759f8db25ccc7108d5ff1f749: workflows 38899947859 e 38899942275 aprovados. Job PostgreSQL 116969430324 confirmou CARTAO_POSTGRES: 27 cenarios aprovados e CARTAO_LIMPEZA: SUCCESS. Deployment b8847ba0-50ba-477f-bc78-bd573e36a7c5 SUCCESS, healthcheck 1/1 aprovado. Commit anterior ff3dcc270b7d17149830a14b970782695263cd33 teve erro de delimitador SQL na fixture de rollback; corrigido no commit subsequente.

Proteção: solicitação UUID por venda, hash dos valores/data/modo/observação, índice único e resultado original armazenado na mesma transação. Testes de reenvio, concorrência com mesma chave, conflito de payload, reenvio após quitação, resposta perdida após COMMIT e rollback após INSERT aprovados. UI retém a tentativa e permite verificar registro enquanto o modal permanece aberto. Recuperação da tentativa após fechar/recarregar o navegador ainda pendente; não certificada.

Pedido fictício 3006 criado pela interface: cliente Qa Storage, produto 9985 QA_LOTE_UI_20261016, uma unidade, R$100, pagamento cartão 2x. Equipe QA_CARTAO_UI_20261016; observação identifica simulação. Convertido pela interface. Não avançou produção.
Repasses exclusivamente contábeis simulados: bruto 40, líquido 38, taxa 2, modo LIQUIDO; bruto 60, líquido 57, taxa 3, modo SEPARAR. UI confirmou dois registros e pedido fora dos pendentes. R$200 ainda pendentes pertencem à fixture 990002 e não foram alterados.
Fluxo: entradas 224, saídas 53, saldo 171. Antes dos repasses, caixa 76; incremento líquido 95. Modo LIQUIDO gera entrada 38; SEPARAR gera entrada 60 e saída 3.
Nenhuma cobrança, transferência ou mensagem externa realizada. Pedido 3005 visualmente confirmado entregue/pago com R$100 antes de iniciar este teste; não foi modificado.

Falha adicional observada: DATE de repasse 16/10 convertido em timestamp UTC apareceu 15/10 21h no Fluxo. Este commit corrige projeção SQL para meia-noite America/Sao_Paulo e mostra somente data para repasses/taxas. Inclui cinco testes PostgreSQL de valores, limites diários e independência do fuso do banco. CI/deployment e conferência visual desta correção ainda precisam ser confirmados nas execuções deste commit.
Próximo: concluir essas verificações; depois recuperação persistente de tentativa incerta no frontend e revisão de edição/exclusão de contas com baixas.
