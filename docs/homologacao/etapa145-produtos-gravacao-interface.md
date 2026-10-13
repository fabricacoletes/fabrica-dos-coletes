# Etapa 145 — gravação com resposta incerta em Produtos

A UI podia deixar Salvando preso após exceção de conexão e repetir uma gravação sem confirmação. Agora exige confirmação válida no JSON de sucesso, separa conflito/rejeição/resposta incerta e bloqueia novo envio nas incertezas e conflitos. Mantém os campos locais, atualiza a lista para conferir e orienta fechar/reabrir. Finally encerra Salvando. Envio limitado a15s; guard contra submissão duplicada; modal/Cancelar/fechamento/Novo Produto bloqueados durante envio. Controle de versão e limite1MiB preservados.

Arquivos: lib/product-save.ts; lib/homologacao-produtos-gravacao.ts; app/produtos/page.tsx; app/api/produtos/route.ts; app/api/produtos/[id]/route.ts; app/api/homologacao/testes/produtos-gravacao-interface/route.ts; tests/product-input.test.cjs; tests/product-save.test.cjs; app/homologacao/page.tsx. Relatório/evidências144 persistidos no mesmo commit.

Commit d9fd2b571da5d8de3552fa00c3bf0263dbb34afe, branch homologacao-isolada. Deployment Railway6e64b376-4c58-46ad-8e19-d10ae7bbfe91 SUCCESS; web e PostgreSQL ONLINE1/1, sem rollout pendente. Build/tipos/73 páginas aprovados, healthcheck/api/health aprovado, Ready325ms. CI38468409213/job115540926354=154/154 sem falhas.22/22 testes locais e TS parcial sem diagnóstico; fora do acumulado funcional.

Execuções reais após deploy, HTTP200, em13/10/2026 UTC:

| Bateria | Resultado | Recebida em |
|---|---:|---|
|145 gravação/UI e limpeza|11/11|21:13:59.771Z|
|143 concorrência/regressão|44/44|21:14:18.971Z|
|142 payload/regressão|24/24|21:14:38.718Z|
|65 autenticação/regressão|43/43|21:14:50.689Z|
|18 barreiras|6/6|21:15:17.282Z|

128 verificações aprovadas; nenhuma reprovação nestas execuções. Acumulado conservador3460, incluindo reexecuções e baseline2157 do usuário, sem CI/locais/manuais. Todos relatórios completos anexos.

FixtureUI145 f4e17a0d-389f-4b84-b736-0ca72df1931e: B preparada com código1000; A cadastrada pela UI código1001, nome NOVO,0.01/ativo. RespostaPOST503 foi gerada somente apósINSERT/identidade registrada para o operador. UI mostrou incerteza, Salvar desabilitado, Cancelar habilitado, cadastro único na lista. B editada para EDICAO EDITADO mantendo0.01/ativo; PUT503 somente depois do COMMIT. UI encerrou Salvando e bloqueou novo envio; fechar/reabrir mostrou nome já gravado e botão habilitado. Sem repetir nenhum envio. ConferênciaSQL confirmou preço/unidade/estado, metadado próprio, ausência de vínculos e hashes anteriores iguais; removeu2produtos e marcador exclusivo. Reload retornou aos3 produtos preexistentes. Observações manuais anexas, não somadas.

Regressão143 removeu produto250007fb-0112-4f62-ae8c-27ede315429e/tagfe4155d9-1c2a-4630-928a-c0f00f0bfa16;142 removeu ae193373-8fb9-470f-ba86-08e42751329e/tag6c66ac7c-3709-41f8-be91-4201b311001a. Catálogo compartilhado e configurações intactos.65 não criou cadastros/credenciais;18 confirmou Chave Geral/IA/follow-ups OFF, webhook/reconciliador bloqueados. Sem estoque, clientes, produção, pagamentos, mensagens ouXML.

Limites:503 controlado pós-commit não certifica interrupção real de rede; não certifica recuperação de rascunho após fechar aba, todos os cargos ou configuração de automações. DELETE incerto ainda pendente. ERP completo ainda não aprovado para produção.

Próxima etapa146: preservar tamanho anterior desconhecido pelo conjunto de botões da UI ao editar somente nome. Gap identificado por revisão do código; não foi reproduzido sobre dados reais. Usar fixture própria P AO GG com campos fiscais fictícios; conferir preservação e depois troca explícita para TAM. XG. Pendências amplas mantidas no relatório143.
