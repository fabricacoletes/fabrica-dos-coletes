# Regressão do atendimento publicado

Execute na raiz do repositório com as dependências de desenvolvimento instaladas:

```sh
node scripts/auditar-publicado.cjs
node scripts/auditar-executor.cjs
node scripts/auditar-integracao.cjs
node scripts/auditar-pdf.cjs
node scripts/auditar-webhook.cjs
node scripts/testar-orcamento-link-postgres.mjs
```

O primeiro teste percorre as opções e interrupções da publicação capturada em
04/11/2026, sem dados de clientes. A fixture preserva o caso que revelou a
ausência do botão de humano nas boas-vindas e os submenus de shorts/abadás.
Para testar outra publicação, forneça `AUDIT_SNAPSHOT` com a mesma estrutura.

O teste do executor reproduz o orçamento após catálogo com memória de outra
jornada. Os testes de integração executam SQL real no PostgreSQL do PGlite:
fila humana com proteção contra concorrência, revisão de mídia sem repetição,
etiquetas por etapa, aposentadoria da recuperação legada, autenticação e
transação somente leitura da auditoria, preparação idempotente do orçamento,
confirmação enviada e rollback quando a conversa muda.

Provedores de mensagens, arquivos e gravação de vínculos no teste do PDF são
simulados. Nenhum desses testes envia WhatsApp ou grava na produção. A integração
real de vínculos continua coberta pelo teste de múltiplos pedidos.

O endpoint autenticado `GET /api/whatsapp/fluxo/auditoria-operacional` consulta
dados agregados da instância em transação READ ONLY. Não executa reconciliação,
não retoma atendimentos, não envia mensagens e não expõe textos ou contatos.
Estados antigos e últimas entradas sem saída são indícios para revisão, não
prova automática de falha ou perda de cliente.

A tela `/whatsapp/auditoria` apresenta a consulta agregada. O encaminhamento
explícito usa POST e considera somente erro com IA ligada e última entrada
sem saída entre 2 minutos e 24 horas. A transição repete a checagem da última
mensagem de forma atômica e não envia mensagens.
