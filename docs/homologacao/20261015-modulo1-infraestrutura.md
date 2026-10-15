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
