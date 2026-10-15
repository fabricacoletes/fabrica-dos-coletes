# Cancelamentos, recebimentos e estoque — 15/10/2026

Continuação dos bloqueios de produção/entrega. Branch exclusiva candidata-producao-segura; HEAD inicial 7638472ba168d779fe94cc1dad5833adcc7a1394. Ambiente autorizado: projeto Railway 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a.

## Falha reproduzida

Commit de teste 82b61ae35b3970e49ca0cf49195b1aca47d45904; run 38721243213, migration 116376050714. Os 22 cenários anteriores e quatro cenários de cancelamento passaram. Venda inativa foi alterada para CANCELADA por POST /api/processos/[id]/status, com HTTP 200 em vez de rejeição. Schema e fixtures removidos mesmo após falha.

## Correções e arquivos

- app/api/processos/[id]/status/route.ts: seleção bloqueada agora restrita a fase VENDA e ativo=true.
- Mesmo arquivo e app/api/vendas/[id]/route.ts: impedir cancelamento direto se o status já indica PRENSA, COSTURA, MATERIAL_EM_LOJA ou ENTREGUE, além do marcador de estoque. Impedir reativação direta com estoque baixado continua obrigatório.
- scripts/testar-producao-postgres.mjs: 13 novos cenários de cancelamento, integridade e rollback; bateria completa de 35 cenários, incluindo os 22 anteriores.
- Este relatório. Nenhuma migração ou alteração de dados Railway.

## Testes previstos neste commit

1. Cancelar venda antes da produção.
2. Cancelar preservando entrada recebida.
3. Bloquear cancelamento com estoque baixado.
4. Bloquear reativação com estoque baixado.
5. Bloquear alteração em venda inativa.
6. Bloquear alteração de orçamento pelo endpoint de status de vendas.
7. Bloquear cancelamento de produção legada sem marcador de baixa.
8–12. Cancelamento antes da produção, preservação de entrada, bloqueio após baixa, produção legada e reativação pelo PATCH de vendas.
13. Erro SQL na gravação do histórico reverte cancelamento inteiro.

São handlers reais com Request/Response, PostgreSQL 16 efêmero, sessão fictícia restrita ao CI e nenhuma integração externa. Os testes comparam recebimentos completos antes/depois e verificam estoque, movimentos, status e identificação do funcionário. Limpeza integral do schema próprio em finally, seguida de conferência em pg_namespace. Não constituem autenticação real ou teste de interface.

Resultado deste commit: consultar jobs build/migration e logs da execução associada; não antecipado neste documento. Deployment também deve ser confirmado na Railway pelo SHA deste commit antes de informar SUCCESS. Reexecuções não aumentam a contagem histórica de casos distintos.

## Estornos e devolução física: pendências explícitas

Não existe endpoint específico de estorno/devolução de estoque no repositório atual. Cancelar um pedido preserva pagamentos, não significa devolução financeira e não devolve material automaticamente. O procedimento pós-produção permanece bloqueado e precisa de fluxo próprio, motivo, responsável, identificação dos recebimentos, idempotência, concorrência e decisão sobre material efetivamente reaproveitável. Não é seguro somar de volta automaticamente todos os itens consumidos.

Nenhum pagamento real, transferência bancária, baixa financeira real ou operação com cliente real realizada. Nenhum dado Railway usado nos testes. Main e produção não alteradas. Chave Geral, IA e follow-ups não modificados; não houve nova consulta SQL de flags nesta etapa.

## Pendências seguintes

Validar telas quando o navegador voltar a estar disponível; concluir especificação e implementação do procedimento explícito de estorno/devolução; anexos/comprovantes e PDFs com persistência; concorrência HTTP com sessões diferentes. Backup restaurável e teste de recuperação continuam requisitos para produção. Não promover automaticamente para main.

## Correção do executor

Run 38721474068, job 116376808823: 34 cenários aprovados antes do último teste; a função SQL de injeção de falha foi publicada com delimitador $ em vez de $$ por expansão de String.replace. Falha do executor, não aprovação de rollback. Fixture/schema removidos. Delimitador corrigido no commit deste complemento e bateria integral reenviada ao CI. Consultar a execução associada para o resultado conclusivo.
