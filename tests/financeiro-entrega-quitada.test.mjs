import test from "node:test";
import assert from "node:assert/strict";
import { validarQuitacaoAposEdicaoDeTotal } from "../lib/financeiro.ts";

test("Venda entregue não pode ter o total aumentado sem pagamento correspondente", () => {
  assert.throws(() => validarQuitacaoAposEdicaoDeTotal("ENTREGUE", 1200, 1000), /integralmente quitada/);
  assert.throws(() => validarQuitacaoAposEdicaoDeTotal("ENTREGUE", 1000.01, 1000), /integralmente quitada/);
});

test("Venda entregue permanece editável quando totalmente quitada", () => {
  assert.doesNotThrow(() => validarQuitacaoAposEdicaoDeTotal("ENTREGUE", 1200, 1200));
  assert.doesNotThrow(() => validarQuitacaoAposEdicaoDeTotal("ENTREGUE", 1000, 1000));
});

test("Vendas ainda em produção não sofrem bloqueio retroativo de edição do total", () => {
  assert.doesNotThrow(() => validarQuitacaoAposEdicaoDeTotal("PRENSA", 1200, 600));
  assert.doesNotThrow(() => validarQuitacaoAposEdicaoDeTotal("MATERIAL_EM_LOJA", 1200, 600));
});
