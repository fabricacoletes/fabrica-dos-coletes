# Etapa 119 — seletor fictício inválido

Preparação: modo homologacao ausente mantém o caminho normal. Presente mas vazio ou diferente de UI118 agora retorna400 antes de banco. O formulário encaminha qualquer valor explícito de fixture ao servidor para validação, em vez de tratar valores desconhecidos como modo normal. Sem fallback para empresa compartilhada quando há intenção de teste inválida.

107 testes Node locais executados e aprovados, com relatório console completo preservado em evidencias119/tests-local-completo.log. O primeiro arquivo redirecionado não apresentou resumo final; a suíte foi repetida com saída capturada diretamente para confirmar a contagem. TypeScript passou. Build/deploy e testes implantados de modo desconhecido/vazio ainda pendentes; não aprovados por antecipação.

A descrição do check UI118 foi corrigida de Observação visual para Nome fantasia; lógica e dados não mudaram. Acumulado permanece2157. Sem fixture119 ou gravação de cadastro compartilhado; main/produção e automações preservadas.
