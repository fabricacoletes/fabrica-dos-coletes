# Pendências do sistema

## PEND-01 — Regime tributário da empresa
**Status:** Pendente  
**Área:** Fiscal / NF-e  
**Descrição:** Confirmar com o contador qual é o regime tributário da empresa antes de configurar as regras fiscais do sistema.  
**Opções possíveis:** Simples Nacional, Lucro Presumido ou Lucro Real.  
**Impacto:** Definição correta de CST/CSOSN e demais parâmetros fiscais da NF-e.

---

## PEND-02 — Credenciais da API oficial do WhatsApp
**Status:** Resolvida  
**Área:** WhatsApp / Atendimentos  
**Descrição:** Obter e configurar as credenciais da Meta WhatsApp Cloud API para conectar o número +55 71 98831-3337 ao sistema.  
**Dados necessários:** Phone Number ID, WhatsApp Business Account ID (WABA ID), token de acesso, token de verificação do webhook e App Secret da Meta.  
**Impacto:** Sem essas credenciais o módulo pode ser desenvolvido e testado internamente, mas ainda não envia nem recebe mensagens reais pelo WhatsApp.

---

## PEND-03 — Dados oficiais do PIX
**Status:** Resolvida  
**Área:** WhatsApp / Financeiro  
**Descrição:** Dados oficiais do PIX informados e incorporados à resposta automática.  
**Chave PIX:** 71 98831-3337  
**Nome:** Stagg Sport - Fábrica dos Coletes  
**CNPJ:** 52.261.915-0001-54  
**Banco:** Bradesco  
**Impacto:** A resposta automática de PIX já pode ser montada com todos os dados.

---

## PEND-04 — Credencial da IA do WhatsApp
**Status:** Resolvida  
**Área:** WhatsApp / IA  
**Descrição:** Configurar no Railway a chave da OpenAI e o modelo que serão usados pela IA para coletar e organizar as informações dos clientes.  
**Variáveis necessárias:** OPENAI_API_KEY e OPENAI_MODEL.  
**Impacto:** Sem essas variáveis, o WhatsApp continua recebendo mensagens e usando respostas fixas, mas a coleta inteligente da IA fica desativada.

---

## PEND-05 — Teste real ponta a ponta do WhatsApp
**Status:** Pendente  
**Área:** WhatsApp / Operação  
**Descrição:** Enviar uma mensagem real de outro telefone para o número da fábrica e validar recebimento, resposta da IA, PIX, anexos e vínculo com pedido.  
**Dependência:** Acesso ao WhatsApp da empresa para executar o teste real.  
**Impacto:** A integração está configurada, mas o fluxo completo ainda precisa ser validado com tráfego real.

---
