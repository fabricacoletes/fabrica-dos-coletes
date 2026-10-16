# Liberação de produção — procedimento operacional

**Situação:** candidata compilada no GitHub Actions (run 38550809046, sucesso). PR #1 é rascunho. Não efetuar merge/deploy sem gates concluídos.

## 1. Inventário do banco real (somente leitura)
1. No projeto Railway `fabrica-dos-coletes`, ambiente `production`, serviço `Postgres`, abrir o console/cliente SQL autorizado; não publicar porta TCP nem compartilhar credenciais.
2. Executar o script `docs/diagnostico-schema-producao.sql`. O script consulta apenas `information_schema.columns`; não altera registros.
3. Comparar as colunas encontradas com as esperadas, principalmente `processos.valor_entrada_acordado` e `processos.desconto_total`. Registrar somente metadados (coluna, tipo, nullable), sem exportar clientes/pagamentos.
4. Se houver divergências, preparar migração versionada e reversível; executar **apenas depois do backup comprovado** e de aprovação explícita.

## 2. Backup restaurável — requisito obrigatório
1. Confirmar no painel Railway a existência, data, cobertura e retenção dos backups/snapshots de produção. Volume persistente não equivale a backup.
2. Fazer cópia segura/criptografada do banco e dos arquivos de upload, usando recursos habilitados e mantendo segredos fora do Git.
3. Testar restauração **em ambiente isolado**, verificar consistência e documentar duração, versão do PostgreSQL, data e sucesso. Não restaurar no serviço de produção.
4. Definir procedimento e responsável pelo rollback. Até isso ser confirmado: **bloqueado**.

## 3. Segurança de integração
- Conferir a configuração das chaves Geral, IA e follow-ups e o cron. Não pressupor que `cronSucceeded` significa desativado.
- Não transferir rotas `/api/homologacao/**`, fixtures, webhooks de teste nem o bloqueio rígido de banco em `lib/db.ts`.
- Conciliar manualmente webhook Meta e política de pagamentos; comprovante de imagem não é prova de crédito.

## 4. Gate final
- [x] Branch candidata isolada da `main`
- [x] CI TypeScript e Next.js build aprovados (run 38550809046)
- [ ] Schema SQL real conferido
- [ ] Backup e restauração confirmados
- [ ] Migrações e módulos financeiros avaliados
- [ ] WhatsApp/cron verificados sem envios reais
- [ ] Revisão e aprovação explícita para janela de deploy

**Sem todos os itens, não publicar.**

## Decisão operacional — 14/10/2026
- Usuário informou que a opção de backup no Railway não está disponível atualmente; contratação futura do plano Pro foi planejada. **Backup automático fica pendente**, sem impedir revisão de código e preparação da candidata.
- Não interpretar adiamento do backup automático como autorização de deploy/migração com risco aos dados. Antes de qualquer migração em produção, obter cópia manual consistente e recuperação testável ou alternativa equivalente, com autorização explícita.
- Evitar repetir solicitações de configuração de backup até que o plano seja contratado; prosseguir nas tarefas sem escrita no banco.
