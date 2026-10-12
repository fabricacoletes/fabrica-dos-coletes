# Etapa 117 — relatórios e preservação de falhas

Código: `63fa9d0fd355a1d7474678019a671b5061757808`. Deployment: `220866ee-372f-4da8-9209-fcfe7a71df94`, SUCCESS/Online, uma réplica ativa e nenhuma crashed. Actions `38300933137` passou. 93 testes Node locais e TypeScript passaram.

O normalizador preserva status HTTP, data de recebimento, Content-Type e corpo integral. Resposta sem relatório, contagem impossível, lista inválida, HTTP de erro ou verificação reprovada não recebem aprovação. Sem contagem confirmada substitui o antigo 0/0 sem evidência de execução.

O histórico acrescenta cada execução ao armazenamento do navegador, conserva falhas anteriores e restaura os últimos resultados após recarga. A tela permite abrir e baixar o JSON completo, com a resposta original. Conteúdo ilegível ou quota de armazenamento geram aviso e não apagam registros anteriores. Essa persistência é local; não sincroniza navegadores.

## Validação implantada

- POST controlado autenticado de `relatorio-transporte` respondeu HTTP 502 e JSON `{}`. A tela mostrou erro explícito e sem contagem confirmada. Nenhum teste de negócio foi executado por essa resposta.
- Após recarga, a falha reapareceu no histórico com a mesma data, HTTP 502 e corpo `{}`. O JSON baixado existe, foi lido e corresponde ao resultado exibido.
- A auditoria 18 posterior passou em 6/6: flags desligadas, PostgreSQL isolado, reconciliador bloqueado e webhook bloqueado.
- Outra recarga restaurou os dois registros: falha controlada e auditoria aprovada. Não houve aviso de perda de armazenamento nesta execução.
- A tela de empresa foi reinspecionada com campos no padrão visual. Editar Nome fantasia apenas no formulário e clicar Recarregar restaurou o valor original, sem POST válido no cadastro compartilhado.

Evidências: `evidencias117/502-controlado.json`, `auditoria18.json` e `empresa-tela-final.jpg`. O build local padrão falhou com ENOTEMPTY em `.next/export/_next`; log preservado. A repetição passou com preload local de retentativa exclusivamente na remoção de `.next/export`. Esse preload não foi publicado. O build padrão do Railway passou.

Limites: quota/armazenamento ilegível foram testados com stores simulados, não provocados no navegador real; sem sincronização externa do histórico. Teste visual no viewport observado, sem cobertura de todos os dispositivos. A resposta 502 controlada não é aprovação funcional nem falha de deploy. Reexecução 18 e testes locais não aumentam o acumulado documental de 2.111 asserções de baterias.

Próxima etapa 118: concorrência HTTP e duas abas de empresa em cadastro fictício exclusivo, seguido de limpeza. Main, produção e automações preservadas.
