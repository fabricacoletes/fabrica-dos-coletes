# Concorrência e conversão financeira — 15/10/2026

Branch autorizada: candidata-producao-segura. Main e produção não alteradas.

## Evidências confirmadas

O commit f7a6b9390516181606193a2216f79faaf2eddd97 terminou com os workflows 38650256416 e 38650251446 em SUCCESS, jobs build e migration aprovados. Logs confirmam PostgreSQL 16 efêmero, teste de concorrência de mensagens executado, DDL reaplicado e índice único verificado. Oito casos simulados de conversão também passaram. Consultar resultados anteriores não acrescenta novas verificações.

O commit 24788792163b13d944da04fb2be5f31214e9e46f acrescentou a execução real da função converterOrcamento, helpers financeiros e transações PostgreSQL. Workflows 38679887751 e 38679892443 concluídos SUCCESS. No run de push: build 116241781737 e migration 116241781917 aprovados. Os logs completos da migration registram 15 casos aprovados e LIMPEZA_POSTGRES: schema e todas as fixtures removidos. Casos: sem pagamento; parcial com dois recebimentos; quitado; inativo; cancelado; resumo divergente; recebimento excedente; cartão 3x sem criar recebimento; cartão 4x rejeitado; total zero; desconto líquido; desconto legado; desconto excessivo; rollback SQL após UPDATE; duas conversões concorrentes gerando somente uma venda e um histórico. Não contar a segunda execução do workflow como novos cenários distintos.

Railway isolado: projeto 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a, web fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c. Deployment 74a7a360-6f8b-40d1-bf76-4fd4aa37ccaf do commit 24788792 em SUCCESS. Web e PostgreSQL Online, cada um com 1/1 réplica ativa, nenhuma operação pendente. Runtime Ready in 228ms; follow-ups desativados por FOLLOWUPS_ENABLED. Build aprovado com avisos de CompressionStream/DecompressionStream da dependência jose no Edge Runtime; autenticação no navegador ainda não validada. A falha histórica e7e6bcb9-5beb-4381-aae0-daa098c3af28 não corresponde ao deployment atual. Três serviços auxiliares aparecem Online mas com zero réplicas executando. Serviço web não possui domínio público; nenhum domínio foi criado.

## Ampliação em avaliação

O mesmo script agora adiciona 12 cenários do POST real de pagamento WhatsApp com Request/Response e PostgreSQL real: rejeição sem conferência manual antes de consultar banco; entrada parcial convertendo com número e funcionário preservados; repetição sem efeitos; mensagem reutilizada em outro pedido rejeitada; mensagem independente quitando; mesma mensagem simultânea; mensagens concorrentes excedendo saldo; mensagens concorrentes quitando; divergência bloqueada; cartão 4x rejeitado; cartão 3x confirmado manualmente; erro SQL após conversão e inserção revertendo todos os lançamentos e históricos.

Os 12 novos casos foram executados e APROVADOS no commit 2a6ec968d4f51151e9df26e4bc237fa5e6ae6b65, somando 27 cenários distintos no script. Run de push 38680460803: migration 116243583629 e build 116243583935 SUCCESS. Logs completos registram cada caso e confirmam a remoção de todas as fixtures. Syntax check local aprovado. Sessão de funcionário é fictícia e o download de mídia externa é bloqueado no teste. Isso não certifica login, middleware, rede HTTP, arquivos reais nem banco implantado. Não cria acesso alternativo no sistema. Schema exclusivo UUID, host local, CI/GitHub Actions e database homologacao_ci obrigatórios; ignora DATABASE_URL. Limpeza limitada ao schema criado pela própria execução e confirmada por pg_namespace.

## Restrições e próxima etapa

PIX/cartão exclusivamente manuais, sem gateway. Nenhuma configuração de automações foi alterada; Chave Geral e IA aguardam leitura autenticada, follow-ups desativados confirmados pelo log. Nenhuma mensagem externa ou operação financeira real executada.

Promoção de produção BLOQUEADA até backup restaurável, restauração ensaiada em ambiente descartável, integridade e reconciliação pós-restauração, plano de rollback e autorização específica para main/produção. Plano Railway apropriado permanece pendente conforme decisão do usuário. O plano existente docs/GATE-PROMOCAO-PRODUCAO.md continua aplicável.

Deployment 61a0c82b-2f2f-4625-95f5-aaa3b9ae53ca do commit 2a6ec968 confirmado SUCCESS; runtime Ready in 207ms e follow-ups desativados pelo log. Nenhum cenário reprovado nesta bateria. Nenhuma correção de código de aplicação foi necessária. A execução em CI não é teste funcional após deploy: essa validação permanece pendente por ausência de domínio/entrada HTTP no ambiente temporário. Próximo passo: infraestrutura segura de testes HTTP e homologação autenticada, incluindo login, Chave Geral/IA e revisão das páginas. Backup/restauração e promoção continuam bloqueados conforme os gates.
