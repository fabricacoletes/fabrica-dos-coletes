# Auditoria de dependências de runtime — 15/10/2026

Ambiente: branch `candidata-producao-segura`. Não aplicar automaticamente à `main`.

## Evidência
- GitHub Actions run `38805271119`, job build `116664372301`.
- `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` seguido de `npm audit --omit=dev --audit-level=high`.
- Resultado observado: **5 vulnerabilidades HIGH**, cadeia `whatsapp-web.js -> puppeteer -> @puppeteer/browsers -> extract-zip`.
- Advisory indicada no próprio log: GHSA-7pqw-9j4j-h8q3; risco de escrita fora do destino via entradas de arquivo simbólicas.
- O npm recomenda atualização forçada de `puppeteer-core` para `25.14.0`, **com mudança incompatível**.
- O passo de auditoria é informativo (`continue-on-error: true`): CI verde não implica zero vulnerabilidades.

## Pendência de correção
Não executar `npm audit fix --force` diretamente em homologação sem confirmar compatibilidade do WhatsApp local e regressões de mídia. Avaliar estratégia de atualização conjunta de Puppeteer, Puppeteer Core e dependências transitivas; gerar lockfile versionado para reproduzir resoluções, executar auditoria, TypeScript/build, testes isolados de sessão e pareamento controlado. Não enviar mensagens externas nem apagar perfil existente.

## Critério para encerrar
Comprovar auditoria de runtime sem HIGH/CRITICAL (ou aprovar formalmente uma exceção de risco justificada), CI e Railway SUCCESS, inicialização Chromium, leitura segura das mídias e recuperação da sessão no volume persistente. O aceite operacional de pareamento depende de intervenção humana se sessão não existir.
