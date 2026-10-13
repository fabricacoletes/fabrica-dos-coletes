# Etapa143 — concorrência de edição de Produtos

Pendência: PUT atualizava sem versão e permitia sobrescrever edição de outro operador. GET passou a fornecer checksum integral da linha; PUT exige versão32hex e executa UPDATE condicionado no PostgreSQL, com transação, espera limitada e rollback. Conflito409/codigoPRODUTO_EDICAO_CONFLITO ou404 para ausente; sucesso devolve versão nova. Campos omitidos preservados; limite1MiB mantido. UI envia a versão, mantém campos locais após conflito, bloqueia Salvar e atualiza catálogo; cancelar/reabrir usa dados atuais.140/142 utilizam versões explicitamente lidas, sem injeção automática que mascararia testes negativos.

Arquivos: lib/product-input.ts;app/api/produtos/route.ts;app/api/produtos/[id]/route.ts;app/produtos/page.tsx;tests/product-input.test.cjs;app/api/homologacao/testes/produtos-edicao-concorrencia/route.ts;app/api/homologacao/testes/produtos-crud/route.ts;app/api/homologacao/testes/produtos-limites-payload/route.ts;app/homologacao/page.tsx.

Código e89a1476185314b1944e9ce2e95139ce2c13311a (deploymentdd42e8f8-e2d7-4787-84a0-7dd7374412cc SUCCESS). Correção do roteiro bc6f8c255be265d0373d7b87375154dbecb2ffe8, branchhomologacao-isolada, deployment0ad379f3-574f-4153-9f39-6dfdfe823835 SUCCESS/ONLINE web ePG1/1, sem pendências de rollout. Build/tipos/73páginas aprovados, healthcheck/api/health aprovado, Ready198ms. CI38465857147/job115532357594=139/139, zero falhas.14/14 locais e análise TS dos arquivos alterados sem diagnóstico; fora do acumulado funcional.

Primeira bateriaHTTP500 às20:48:27.062Z:4/5, fixture rejeitada400 por unidade m² em vez de M² canônica. Cadastro não criado, catálogo intacto/OFF; nenhum destes4 acertos contado no acumulado. Corrigido somente o roteiro/unidade, conservando validação da API. Relatório reprovado anexado.

Após correção/deploy, todas execuções completas HTTP200 em13/10/2026 UTC:
-14344/44 às20:52:48.994Z, tagfa1cd717-7327-4109-ad3c-c7053d932ea9, produtod442e3f0-0c0b-4286-8948-4bdae6df96c3. Três disputas com exatamente200/409, vencedor sem mistura; versões antigas409/hashes iguais, versões ausentes/inválidas400, recuperaçãoGET/PUT200, omitidos/fiscal preservados, desconhecidos400, inexistente404, limpeza/hash/OFF.
-14063/63 às20:53:21.820Z, tag05406c1a-e667-4135-afd4-70632fbd29c4: cadastro/centavos/UUID/inatividade/duplicidade/corrida/campos parciais com versão atual.4produtos próprios removidos, hash anterior igual.
-14224/24 às20:53:48.287Z, tag1c6c9703-cb5c-487a-a20b-27ba98b672ad:POST/PUT1048576bytes aprovados,1048577ASCII e1048785UTF8 rejeitados413, corpoJSON/UTF8 inválido400, textos/preço, preservação, limpeza própria64c50cfd-445a-469c-a85f-9d5802185ab8.
-186/6 às20:54:07.224Z:PG responde, webhook/reconciliador bloqueados, Chave Geral/IA/follow-ups OFF após UI eHTTP.

Total aprovado137; acumulado conservador3231, incluindo reexecuções e baseline2157 fornecido pelo usuário, sem somar CI/locais/manuais ou execução reprovada.

UI real duas abas do mesmo operador: fixtureTESTE HOMOLOG_UI143:38d4fa26-0b43-404f-9386-8e5773293abf/código1000/preço0.01. Ambas abertas antes das edições; A gravou VENCEDOR, B OBSOLETO recebeu conflito visível/Salvar desabilitado; cancelar/reabrir exibiu VENCEDOR com botão habilitado, RECUPERADO persistiu após recarga. Fixture removida pelo modal exato, reload retornou aos3 produtos anteriores, não removidos. Provas/observação anexas; manual fora da contagem. UIexecutada no deploymente89, mesmo código de aplicação de bc6 (este alterou somente unidade da bateria).

Sem clientes reais, pagamentos, stock/movimentações, produção, XML ou mensagens. As configurações separadas de automações não estão incluídas no checksum de Produto; concorrência entre cargos e perda real de rede não certificadas. ERP completo ainda não aprovado para produção.

Próxima etapa144: carregamento/erro da tela Produtos, resposta200 sem lista e recuperação, com marcador próprio sem cadastros comerciais. Pendências adicionais: gravação incerta pela UI; vínculos de estoque; snapshot entre agregados dos relatórios; Vendas/Produção versionamento completo; provedor fiscal externo e integrações reais dependentes de credenciais/autorização específica.
