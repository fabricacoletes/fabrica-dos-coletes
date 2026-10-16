# Módulo 1 — infraestrutura e armazenamento — 15/10/2026

HEAD inicial da candidata: 688379d74ca3c72b1ca566d80cd347b7cb6cccd8. Main conferida sem alteração: e7d218a38fe06f1277846f5c4736037695b88394.
Projeto isolado 0eca9c65-548e-4363-85eb-4cb19edc7d7a, ambiente aa8a3446-da13-45e0-9f38-886743a0308a, web fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c.

## Preflight observado

Deployment cf7ae499-56c5-4b75-93aa-a792a3b65a53 em SUCCESS. Aplicação e PostgreSQL com 1/1 réplica em execução; os três jobs auxiliares antigos têm 0 réplicas em execução. Volume 310dab56-d384-4e1d-8917-728014b580b0 de 1024 MB montado no web em /data/uploads. PostgreSQL possui volume separado. Nenhuma alteração staged.

Healthcheck em 15/10/2026 15:33:41 UTC: HTTP 200, ok=true, database=connected.

Variáveis Railway consultadas por OAuth: nomes disponíveis, valores ocultados. UPLOAD_DIR existe; UPLOADS_DIR e WHATSAPP_WEB_PROFILE_PATH não estão definidos no serviço. Não foram solicitadas ou exibidas credenciais.

## Padronização

Fotos e diagnóstico usavam raiz fixa; mídia recebida usava somente UPLOADS_DIR, enquanto anexos e comprovantes usavam somente UPLOAD_DIR. Novas escritas desses componentes passam a usar a precedência comum UPLOAD_DIR, UPLOADS_DIR, /data/uploads. Catálogo já tinha essa precedência. Nenhum arquivo existente foi movido ou apagado; leituras por caminho persistido no banco continuam iguais.

O perfil local permanece com o caminho explícito WHATSAPP_WEB_PROFILE_PATH ou o default existente /data/uploads/.waweb_profile. Não alterar esse default ou mover uma sessão sem inspeção/migração. Esse default está dentro do volume informado.

## Prova interna opt-in do volume

scripts/storage-volume-probe.mjs é executado no startup antes do aplicativo, mas permanece sem ação quando FDC_STORAGE_PROBE_ACTION está ausente/disabled. Ativação restrita aos IDs exatos do projeto, ambiente, serviço e volume de homologação. Não há endpoint, autenticação alternativa, acesso a banco ou chamada WhatsApp.

A prova cria três pequenos arquivos fictícios identificados e manifesto com SHA-256/deployment em diretório exclusivo .fdc-storage-probe-UUID. Na próxima inicialização compara bytes, hashes e deployment. Limpeza só remove nomes exatos após validar manifesto e conteúdo; não enumera/remove documentos ou sessões existentes. Apenas verifica existência/caminho do perfil; isso não comprova recuperação de sessão WhatsApp.

Teste local: scripts/testar-storage-volume-probe.mjs, 8 verificações aprovadas incluindo ambiente bloqueado, criação, leitura após mudança de ID, rejeição de raízes divergentes, corrupção e limpeza idempotente. Diretório temporário removido. Não equivale a prova Railway. Workflow inclui o teste.

Resultado de CI, deployments e prova real deste commit devem ser lidos nas execuções/logs associados; este documento não antecipa aprovação.

## Bloqueios e limites

Navegador ChatGPT Work indisponível nesta sessão: nenhum recurso CUA/browser disponível. Não foi contornada autenticação. Upload/download autenticados com comparação SHA antes/depois do redeploy continuam pendentes, assim como fotos/catálogo/comprovantes pela interface. A prova interna só certifica I/O no volume se os logs efetivamente o demonstrarem.

Recuperação real da sessão WhatsApp não executada; nenhuma sessão foi aberta, apagada ou desconectada. Pareamento manual, se necessário, deve ocorrer pela interface. Não ativar Chave Geral, IA ou follow-ups.

Volume não substitui backup restaurável. Módulo 1 não deve ser declarado 100% concluído enquanto os critérios pendentes não tiverem evidência real.

## Evidências adicionais e incidente da prova

Commit 45216e7: 24 cenários de anexos/fotos aprovados no job 116516768339, run 38762386685; 34 conversão/recebimento, 35 produção/entrega/cancelamento e 6 PDF também aprovados com limpeza. Run 38762397104 igualmente aprovado. Sete requisições HTTP sem sessão a listagem/anexo/comprovante/foto/catálogo/mídia/perfil retornaram 401.

O startup da prova bloqueou o deployment e686e4f1-07ad-433d-a74a-41bbbabca370 ao detectar raízes divergentes. Isso deixou a homologação temporariamente em 502; foi falha da integração da prova ao startup. Corrigido no commit dd8b7c28: a prova passa a registrar falha sem impedir início do app. Rollback 50e7c880-96d5-41f5-a24b-5c05aa459fa6 em SUCCESS e HTTP 200/database connected às 15:52:34 UTC recuperou o acesso. A versão dd8b7c28 depois foi publicada no deployment b392b442-3fc4-4b4b-a034-9bce97935436, SUCCESS, com jobs build/migration aprovados nos runs 38763062757 e 38763072263.

Logs reais da versão diagnóstica mostraram UPLOAD_DIR=/tmp/fdc-teste-uploads e volume=/data/uploads. Interface autenticada /sistema/armazenamento, após publicação da versão com raiz configurável: 0 arquivos e ENOENT na raiz temporária. Portanto, não havia diretório atual a migrar; nenhum conteúdo foi movido/apagado. Valores anteriores a redeploys já ocorridos não foram recuperados nem declarados preservados.

Configuração de homologação corrigida para UPLOAD_DIR=/data/uploads e UPLOADS_DIR=/data/uploads. A prova deve confirmar criação/leitura/limpeza em deployments distintos antes de aprovação. Valores alterados com skipDeploys e aplicados pelo próximo deployment deste commit.

Navegador CUA foi encontrado e está funcional; a indisponibilidade descrita inicialmente era uma identificação incorreta da ferramenta. A sessão de Teste Automatizado estava autenticada e foi reutilizada sem ler credenciais. Navegação direta a /api foi bloqueada pelo cliente do navegador; interfaces normais funcionam. Logs de telemetria do navegador com 403 não são bloqueio do ERP. Interface confirmou Chave Geral, IA e Fluxo da IA desligados; nenhuma chave foi alterada.

Foi identificado também que abrirConexaoFotos existia, mas nenhum botão o acionava. Este commit recoloca Conectar Fotos, que apenas abre o diagnóstico/pareamento já existente. Não gera QR automaticamente nem apaga sessão. Pareamento/reconexão real permanece pendente.

Auditoria isolada das dependências declaradas: npm audit identificou 11 ocorrências (10 altas, 1 moderada), incluindo cadeias puppeteer/extract-zip/basic-ftp e postcss/next. Correções propostas incluem majors; não foi executado npm audit fix --force. Compatibilidade, atualização e nova auditoria são pendências de segurança; não declarar módulo completo.

## Retomada WORK 02 — evidências de 15/10/2026 16:20 UTC

Main relida e preservada em e7d218a38fe06f1277846f5c4736037695b88394. Alterações somente na candidata e no ambiente isolado.

Sessão existente de Teste Automatizado reutilizada pelo navegador. Pedido fictício 3004 (c1150000-0000-4000-8000-000000000002), marcador QA_STORAGE_20261015. TXT recusado com HTTP 400; nenhum anexo foi criado. Isso revelou erro invisível na aba Arquivos; corrigido em fb25400ada2b8784bf5618ef64137b17be61bd3f, com role=alert e filtro de formatos permitidos. Workflows 38767115648 e 38767105224 concluídos success.

Upload autenticado de PNG: anexo 1aadd54a-65b5-41ac-82a4-4e59b47207ae. Comprovante no pagamento fictício fe37d956-c66e-41f2-b1db-e5258e1e2112, R$1,00, observação explícita SEM TRANSACAO REAL. Não houve pagamento externo, envio WhatsApp ou quitação integral.

Ambos baixados antes e depois do deployment e7e0b942-2de5-4962-9015-bb48f8c9424d, observado SUCCESS. SHA-256 em todas as cópias: 392b080aea5854cb5f9a9ec811afa0d0e11e4ccde776789853f3545f7550e3fd. Isso comprova persistência dos arquivos e dos vínculos no banco nesse redeploy. Fixtures mantidas identificadas para acompanhamento; não declarar limpeza concluída.

O redeploy f3f2ee56 foi supersedido pelo commit e terminou REMOVED, sem aprovação. A prova de startup de e7e0b942 registrou VERIFIED, differentDeployment=true e hashes dos três arquivos preservados. Perfil dentro do volume, mas profileExists=false: restauração de sessão real continua sem evidência.

Auditoria local isolada das mesmas dependências: 11 ocorrências (10 altas e 1 moderada). Overrides postcss 8.5.30 e basic-ftp 6.2.1 reduziram para 5 altas, nenhuma moderada/crítica. Instalação e smoke offline de parse/stringify PostCSS, construção/fechamento basic-ftp, import Puppeteer e construção WhatsApp Client passaram sem inicializar sessão ou rede. Este commit aplica esses overrides; a aprovação de build/CI/deploy deve ser conferida nas execuções associadas. Não afirmar auditoria zerada. Restam extract-zip e sua cadeia Puppeteer/WhatsApp; migração major requer validar Node/Chromium e API.

Pendentes: nova leitura autenticada pós-atualização; confirmação visual da mensagem de erro corrigida; fotos/catálogo/mídias pela interface; limpeza estritamente identificada das fixtures; restauração real de sessão (não existe sessão salva neste ambiente); backup/restauração (anteriormente adiado pelo usuário). Módulo não está 100% concluído.
