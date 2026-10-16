# Gate de promoção — ERP Fábrica dos Coletes

Branch de preparo: `candidata-producao-segura`; origem: `main`.
NÃO fazer deploy da candidata em produção até todos os gates serem comprovados.

## Já selecionado
- `lib/estoque.ts`, `app/api/estoque/movimentar/route.ts`, `app/estoque/page.tsx`: correções de concorrência, saldos NUMERIC, validações e erros de rede, homologadas na bateria 147 (22/22).
- Sem rotas de testes artificiais, sem alterações na `main`, nos volumes ou no banco de produção.

## Bloqueios objetivos
- A homologação acumula 323 commits à frente e 2 exclusivos da `main`; o diff retorna 300 arquivos e não autoriza merge integral.
- `app/api/orcamentos/[id]/aprovar/route.ts`: a produção trata pagamento por cartão como quitado já na conversão; a homologação usa `lib/orcamento-conversao.ts` e consulta registros efetivos. Exige portar e validar `lib/quote-total.ts` e a coluna `desconto_total` antes da troca.
- `lib/financeiro.ts`: regra de entrada padrão 60% na produção versus entrada acordada armazenada na homologação. Não substituir sem validar leitura/escrita de `valor_entrada_acordado` em todo o ciclo.
- `app/api/processos/[id]/pagamentos/route.ts` e `app/api/vendas/[id]/route.ts`: fazem referência a utilitários de homologação e schemas adicionais; selecionar dependências seguras e remover mecanismos de injeção de falha.
- `app/api/whatsapp/webhook/route.ts`: na produção, análise visual pode registrar pagamento e converter orçamento automaticamente; na homologação, comprovantes apenas geram evidência para conferência. Precisa decisão explícita de política financeira e teste sem dados de clientes.
- Confirmar backup restaurável do PostgreSQL de produção; volume persistente não comprova backup.
- Confirmar automações Meta/WhatsApp e cron desligadas antes de qualquer promoção.

## Evidências já obtidas
- Bateria 147: 22/22; UI40: 7/7; UI41: 12/12, com limpeza da fixture.
- Esses resultados certificam a homologação, não o código parcialmente selecionado na candidata.
- Produção Railway separada existe e está na branch `main`; sem alteração realizada nela.

## Condições de saída
1. Conciliar diferenças com a `main` e revisar todos os módulos e migrações.
2. Build e teste da candidata sem usar produção ou banco real.
3. Backup e procedimento de restauração demonstrados no ambiente definitivo.
4. Aprovação explícita de janela de deploy e rollback; ativação de IA/automação continua independente.

## Revisão de esquema — 14/10/2026
- Na `main`, `lib/ensure-process-lifecycle-schema.ts` **não cria** `valor_entrada_acordado`; na homologação, cria via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. Isso prova diferença no código, mas **não** prova ausência no banco real.
- `lib/db.ts` da homologação implementa isolamento obrigatório por variáveis de ambiente; **nunca** copiar esse arquivo para produção.
- `lib/orcamento-conversao.ts` homologado consulta `processos.desconto_total` e usa `lib/quote-total.ts`; a existência dessa coluna no PostgreSQL de produção ainda precisa ser conferida em modo somente leitura.
- NÃO promover `lib/financeiro.ts` isoladamente: a função homologada exige `valorEntradaAcordado`, enquanto chamadores atuais da `main` podem omitir esse argumento e bloquear o fluxo.
- Antes de portar essas rotas: verificar colunas por consulta apenas de leitura ao `information_schema`, confirmar estratégia de migração reversível, backup restaurável e chamadas da nova assinatura. Sem escrita no banco real nesta fase.

## Fechamento objetivo da candidata — 14/10/2026
- PR #1 / candidata: 29 commits à frente de `main`, sem commits pendentes da `main`, 15 arquivos divergentes. Último CI observado: run 38567319014, SUCCESS.
- Arquivos **ainda idênticos à main** e que exigem conciliação antes da promoção geral: `app/api/orcamentos/[id]/aprovar/route.ts`, `app/api/processos/[id]/pagamentos/route.ts`, `app/api/whatsapp/webhook/route.ts`, `app/api/processos/[id]/aprovar-layout/route.ts`.
- A candidata incorpora parcialmente Vendas/Produção/Estoque, mas não equivale à homologação integral (mais de 300 commits exclusivos e 300 arquivos mostrados no diff de homologação).
- Critério de encerramento: (1) conciliar regras reais de confirmação de pagamentos, inclusive cartão e comprovantes, sem lançamentos indevidos; (2) conciliar a persistência da entrada negociada e esquema efetivo; (3) revisar caminhos Meta/IA mantendo chaves desligadas; (4) validação integrada de Vendas/Produção sem fixture de produção; (5) mecanismo de recuperação aprovado para qualquer alteração no banco. Nenhum gate é substituído por build verde.
- Backup automático Railway Pro: **pendência futura por decisão do usuário**. Não repetir a solicitação; migração em produção requer alternativa segura e comprovável de recuperação.
- NÃO efetuar merge, deploy ou escrita no banco de produção sem resolver essas condições e obter aprovação.

## Evidência CI — deduplicação PostgreSQL isolado (14/10/2026)
- Commit `c5fd33e0`; run GitHub Actions `38588879589`: **SUCCESS**.
- Jobs independentes: `build` (115938123725) **SUCCESS**; `migration` (115938123238) **SUCCESS**.
- Job `migration`: PostgreSQL 16 descartável; aplica arquivo SQL duas vezes, recusa duplicata da mesma `solicitacao_id` dentro do pedido e aceita uso em outro pedido.
- Escopo **não validado** por esse CI: esquema e dados do Railway, integração HTTP de pagamento, transações com comprovante, WhatsApp e deploy da candidata.
- Próximo gate: leitura do esquema do banco de homologação, aplicação controlada da migração lá e teste HTTP integrado com registros fictícios e rollback/limpeza, sem acessar banco de produção.
