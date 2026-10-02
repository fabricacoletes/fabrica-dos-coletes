# Pendências do sistema

## PEND-01 — Regime tributário da empresa
**Status:** Pendente  
**Área:** Fiscal / NF-e  
**Descrição:** Confirmar com o contador qual é o regime tributário da empresa antes de configurar as regras fiscais do sistema.  
**Opções possíveis:** Simples Nacional, Lucro Presumido ou Lucro Real.  
**Impacto:** Definição correta de CST/CSOSN e demais parâmetros fiscais da NF-e.

---

## PEND-02 — Credenciais da API oficial do WhatsApp
**Status:** Pendente  
**Área:** WhatsApp / Atendimentos  
**Descrição:** Obter e configurar as credenciais da Meta WhatsApp Cloud API para conectar o número +55 71 98831-3337 ao sistema.  
**Dados necessários:** Phone Number ID, WhatsApp Business Account ID (WABA ID), token de acesso e configuração do webhook.  
**Impacto:** Sem essas credenciais o módulo pode ser desenvolvido e testado internamente, mas ainda não envia nem recebe mensagens reais pelo WhatsApp.

---

## PEND-03 — Dados oficiais do PIX
**Status:** Pendente  
**Área:** WhatsApp / Financeiro  
**Descrição:** Informar a chave PIX e o nome do titular que devem ser enviados automaticamente quando o cliente pedir o PIX.  
**Texto padrão já preparado:** “Claro! Seguem os dados para pagamento via PIX...”.  
**Impacto:** O gatilho automático já está estruturado, mas a mensagem real só deve entrar em produção depois de preencher {chave_pix} e {titular_pix}.

---
