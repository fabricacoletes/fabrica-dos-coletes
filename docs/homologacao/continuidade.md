# Continuidade da homologação — Fábrica dos Coletes

## Estado confirmado

Branch autorizada: `homologacao-isolada`. Main e produção não foram alteradas por esta execução. Código 117 `63fa9d0fd355a1d7474678019a671b5061757808` implantado em `220866ee-372f-4da8-9209-fcfe7a71df94`, SUCCESS/Online, 1/1 réplica. Actions `38300933137` passou. Chave Geral, IA e follow-ups desligados; sem mensagens ou pagamentos reais.

## Resultados

- 113: interface conferida no viewport observado.
- 114: título, metadados, texto e PDF simples conferidos.
- 115: PDFs de 80 e 500 itens e texto contínuo de 4.096 caracteres. Conteúdo integral, totais/metadados corretos, 37 páginas renderizadas e nenhum caractere fora dos limites. Falhas e versões intermediárias preservadas.
- 116: 21/21 verificações PostgreSQL reais, três disputas em duas conexões, bloqueio e recuperação. Tabela própria removida; hash da empresa compartilhada intacto. Regressões 110=44/44 e 112=12/12.
- 117: erro HTTP 502 controlado identificado sem contagem inventada, histórico e download preservados após recarga; auditoria 18=6/6; tela de empresa formatada, recarga sem gravação. JSONs e falha/repetição do build local preservados.

Acumulado documental: **2.111 asserções de baterias** (2.090 + 21 da 116). Não equivale a contratos independentes. Reexecuções, mocks e QA visual não foram somados. O histórico 1.669 é informado e não foi integralmente reexecutado.

## Etapa 118 preparada

Cadastro fictício exclusivo para executar GET/PUT HTTP reais de empresa e testar duas abas. Parâmetro explícito UI118; isolamento, namespace, marcador de dono e usuário obrigatórios. 105 testes locais passaram. TypeScript inicialmente falhou por Request opcional na rota GET; corrigido e repetido com sucesso. Falha preservada. Não há fixture 118 criada ainda.

Aguardar CI, build e SUCCESS/Online. Executar Preparar UI118, depois HTTP UI118; ler relatório completo. Abrir o link da fixture em duas abas antes de salvar. A: Nome fantasia `HOMOLOG_UI118_VENCEDOR`. B: `HOMOLOG_UI118_OBSOLETO`, deve rejeitar. Recarregar B, confirmar vencedor, salvar `HOMOLOG_UI118_RECUPERADO`. Verificar/limpar no painel, conferir tabela e vínculo próprios ausentes, empresa compartilhada intacta e flags desligadas. Preservar falhas e corrigir antes de avançar.

## Pendências posteriores

API antiga de Orçamentos sem versão; limites de outras rotas; semântica do catálogo; PDFs com valores extremos; matriz completa dos demais módulos, segurança e dispositivos. Não declarar homologação integral enquanto as verificações obrigatórias estiverem pendentes. A autorização contínua permanece válida.
