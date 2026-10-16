# Preparação do ambiente temporário — 15/10/2026

Escopo exclusivo: projeto 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a, web fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c. Não usar estes scripts em produção. Não alteram main.

## Diagnóstico e acesso

O banco temporário possuía somente o usuário teste-isolado, inativo. Com autorização expressa do proprietário, foi reativado usando senha definida por ele diretamente no Railway. Nenhuma senha foi lida, registrada no Git ou enviada pelo chat. O serviço auxiliar de redefinição foi removido, incluindo suas variáveis. Login real validado pelo navegador e Dashboard renderizado.

O erro Digest 2305507842 era SQL 42P01: contas_receber inexistente. O banco havia sido preparado para testes financeiros específicos, não para toda a aplicação. Foram adicionadas somente estruturas necessárias ao Dashboard e executado o DDL financeiro existente em lib/ensure-finance-schema.ts. Não houve alteração de código de aplicação nem novo build necessário nessa correção de banco. Deployment do executor a9f06eb3-5433-4f71-96d1-af75d56969b5 SUCCESS. As 15 consultas reais de app/page.tsx passaram. Hash dos campos anteriores de processos e do ledger preservado; contagens mantidas em 2 processos, 2 pagamentos e 1 vendedor. Tentativa inicial exigindo base vazia abortou antes de qualquer DDL; após diagnóstico, foi substituída por comparação de dados antes/depois. Não se removeram registros prévios.

Chave Geral (automacao_ativa), fluxo_ia_ativo e followups_ativos confirmados false no banco; mensagens automáticas e comandos também mantidos desligados. Nenhuma mensagem externa, gateway ou pagamento real acionado.

## Orçamentos — carregamento

A página carregava visualmente vazia porque GET /api/orcamentos falhava ao normalizar clientes: coluna equipe_empresa ausente. Também faltavam produtos, itens e histórico. Foram adicionadas colunas/tabelas necessárias, com guardas de projeto/ambiente, transação, timeout, trava e verificação da preservação de contagens, ledger e campos comerciais anteriores.

Executor Railway 439e63dd-86f8-40ff-b108-3c8c95dc9b4d SUCCESS, saída PREPARACAO_ORCAMENTOS_ISOLADO_COMMIT_OK. Quatro consultas SQL reais do GET executadas com sucesso. Log HTTP posterior: GET /api/orcamentos 200 em 2026-10-15T09:41:26.971563420Z. Navegador autenticado: listagem abre e Novo Orçamento carrega vendedor Teste Automatizado; clientes e produtos vazios. Nenhuma fixture nova de orçamento/cliente/produto criada nesta etapa. Não contabilizar reconsultas de resultados como novos testes.

Scripts registrados em scripts/ambiente-isolado: executam somente com os IDs específicos do Railway, via Bun e rede interna. Não publicar endpoint ou TCP para rodá-los. São preparação parcial do ambiente temporário, não migração de produção nem esquema completo do ERP.

## Limites e próxima etapa

Não foi criado, convertido nem pago orçamento pela interface nesta etapa. Ainda preparar cadastro fictício de cliente/produto, conferir defaults e mecanismo de numeração sequencial do banco temporário, então testar criação, edição, conversão e recebimentos manuais com limpeza integral. Evitar que registros antigos 990001/990002 determinem a nova sequência de testes sem revisão. A leitura do código também identificou tabelas WhatsApp ausentes nos logs; homologação completa de WhatsApp continua pendente.

Build/deployment web anterior permanece referente a 136d4c13. Este registro e scripts não alteram comportamento da aplicação; conferir CI e deployment do commit documental antes de informar o estado final. Backup/restauração e promoção para main continuam bloqueados conforme docs/GATE-PROMOCAO-PRODUCAO.md.
