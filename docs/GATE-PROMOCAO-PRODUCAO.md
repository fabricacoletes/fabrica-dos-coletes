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
