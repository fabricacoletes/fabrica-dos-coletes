import assert from "node:assert/strict";
import { validarEntradaAposEdicaoEmProducao, validarQuitacaoAposEdicaoDeTotal } from "../lib/financeiro.ts";

// Pure unit tests: no database, session, WhatsApp or customer data.
const caso = (statusAtual, formaPagamento, valorTotal, valorPago, reposicao = false, valorEntradaAcordado = null) => ({statusAtual, formaPagamento, valorTotal, valorPago, reposicao, valorEntradaAcordado});
const rejeita = (...args) => assert.throws(() => validarEntradaAposEdicaoEmProducao(caso(...args)), /Pagamento insuficiente/);
const aceita = (...args) => assert.doesNotThrow(() => validarEntradaAposEdicaoEmProducao(caso(...args)));

aceita("LAYOUT_APROVACAO", "PIX", 100, 0);
aceita("PRENSA", "PIX", 100, 60);
rejeita("PRENSA", "PIX", 200, 60);
rejeita("COSTURA", "PIX", 100, 59.99);
aceita("COSTURA", "PIX", 100, 80, false, 80);
rejeita("COSTURA", "PIX", 100, 60, false, 80);
rejeita("MATERIAL_EM_LOJA", "PIX", 100, 99.99, true);
aceita("MATERIAL_EM_LOJA", "PIX", 100, 100, true);
rejeita("PRENSA", "CARTAO", 100, 60);
aceita("PRENSA", "CARTAO", 100, 100);
assert.throws(() => validarQuitacaoAposEdicaoDeTotal("ENTREGUE", 101, 100), /quitada/);
assert.doesNotThrow(() => validarQuitacaoAposEdicaoDeTotal("ENTREGUE", 100, 100));
console.log("12/12 casos financeiros de regressão aprovados (unitários, sem banco ou autenticação).");
