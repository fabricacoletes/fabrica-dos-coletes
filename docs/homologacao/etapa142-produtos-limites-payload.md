# Etapa 142 — limites de payload e catálogo inativo

Código: 584e2b08de077679bc0896d9f9d754e60864d43b, branch homologacao-isolada. Deployment Railway: 4e85046a-f16b-44e6-844b-823aeaeaecba, SUCCESS, aplicação e PostgreSQL ONLINE 1/1. Build e TypeScript aprovados, healthcheck /api/health aprovado, Ready 254 ms. GitHub Actions 38459920686/job115512115340:136/136.

POST/PUT Produtos aplicam limite de1MiB antes do banco. GET inclui inativos somente com opção explícita, utilizada na tela Produtos. Arquivos: app/api/produtos/route.ts;app/api/produtos/[id]/route.ts;app/produtos/page.tsx;tests/product-input.test.cjs;app/api/homologacao/testes/produtos-crud/route.ts;app/api/homologacao/testes/produtos-limites-payload/route.ts;app/homologacao/page.tsx.

Execuções reais:142=24/24 HTTP200 em2026-10-13T20:12:18.158Z;140 atualizado=63/63 HTTP200 em20:12:26.367Z;barreiras18=6/6 HTTP200 em20:21:16.675Z. Total etapa93 aprovadas, sem reprovações nestas execuções. Acumulado conservador3094 inclui reexecuções e baseline2157 informado pelo usuário; testes locais/CI/observações manuais não somados. Relatórios integrais anexos.

Fixture API1422fe84920-6d02-4b3e-9ee9-f007f2b7750c removida;4fixtures140 removidas, hashes do catálogo preservados. UI142 e25ab423-fc82-45f2-b2b5-84779a7422b2 criada, inativada, persistida após reload e excluída pelo modal; catálogo retornou aos3 registros preexistentes, não removidos. Observação manual não contada. Sem estoque, clientes, processos, pagamentos, mensagens ou transmissão fiscal. Chave Geral/IA/follow-ups permaneceram OFF e foram conferidos após UI.

Pendência descoberta por revisão: PUT Produto ainda não possuía controle de edição concorrente. Próxima etapa143 implementará versão obrigatória/CAS e testes HTTP/UI; não está aprovada neste relatório. ERP completo ainda não certificado para produção.
