# Execução controlada — pagamentos na homologação

**Não executar em produção.** Os builds e o PostgreSQL descartável do GitHub Actions passaram, mas isso não comprova a compatibilidade com os dados do Railway.

## Passo 1 — identificar o ambiente
Railway: projeto `0576e009-73a6-4963-8890-5be4b3d86885`, ambiente `f7b83f65-2649-4cec-b65e-c22f9979fb47`, Postgres `c3d7dcef-04ee-4ade-9e23-bf25b0f4dd3c`.
Confirmar conexão com a base de **homologação**, sem exibir credenciais ou ativar TCP público.

## Passo 2 — diagnóstico read-only
Executar `docs/migrations/20261014-preflight-pagamentos-readonly.sql` em uma sessão SQL autorizada de homologação. Salvar apenas resultados de estrutura e contagem sem dados pessoais. Verificar colunas `pagamentos.processo_id`, `pagamentos.valor` e existência de índice conflitante.

## Passo 3 — aplicar migração
Somente após confirmar ambiente e ter forma segura de recuperação, aplicar `docs/migrations/20261014-pagamentos-idempotencia.sql` **na homologação**. Não criar esquema em GET/POST. Depois repetir o preflight para conferir as novas colunas e índice.

## Passo 4 — prova integrada
Implantar a candidata em um serviço de testes isolado, apontado apenas para banco de homologação, com automações WhatsApp desligadas.
Criar venda fictícia sem usar dados reais. Registrar um pagamento com `solicitacao_id` UUID, repetir exatamente a mesma solicitação: o segundo POST deve retornar `ja_registrado:true`, sem nova linha. Repetir o UUID com dados diferentes: rejeitar. Novo UUID: registrar somente se saldo permitir. Simular resposta incerta, verificar histórico e recuperar por UUID. Confirmar rollback e remover fixtures.

## Bloqueios objetivos
A integração Railway disponível no chat descreve serviços e implantações, mas não fornece execução SQL interna. Não foi autorizado criar TCP público nem executar migração no banco de produção. A implementação candidata exige a migração antes de receber pagamentos; portanto, **não publicar a candidata em produção** antes destes gates.
