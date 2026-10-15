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

## Complemento — fotos

A escrita anterior usava nome determinístico e podia sobrescrever a foto anterior antes de atualizar o banco. A nova gravação usa nome UUID exclusivo e transação por cliente. Erro anterior ao COMMIT reverte vínculo e remove somente o arquivo novo; resultado incerto do COMMIT preserva arquivo. Arquivos antigos não são apagados automaticamente; retenção e auditoria de órfãos permanecem pendentes. Foto vazia rejeitada, cache no-store e nosniff.

Seis cenários adicionais em scripts/testar-anexos-postgres.mjs cobrem sessão, vazio, MIME proibido, limite 5 MB, raiz/bytes e preservação da foto anterior em falha de UPDATE. A bateria passa de 18 para 24 cenários, sem antecipar seu resultado de CI. O commit anterior d144d44 passou nos jobs build e migration do run 38761967637; a prova real do volume ainda aguarda logs de startup/redeploy.
