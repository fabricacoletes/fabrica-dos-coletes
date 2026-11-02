import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Vendas: alteração rápida de status não oferece liberação financeira manual inoperante", () => {
  const source = readFileSync(new URL("../app/vendas/page.tsx", import.meta.url), "utf8");
  const start = source.indexOf("async function alterarStatus(");
  const end = source.indexOf("async function alterarVendedor(", start);
  assert.ok(start >= 0 && end > start, "Handler de status deve existir");
  const handler = source.slice(start, end);
  assert.match(handler, /const payload=\{status,status_anterior:v\.status\|\|"LAYOUT_APROVACAO"\};/);
  assert.doesNotMatch(handler, /liberacao_financeira_manual|liberacao_financeira_motivo|prompt\(|confirm\(/);
  assert.match(handler, /fetch\("\/api\/processos\/"\+v\.id\+"\/status"/);
});

test("Contrato: API de status mantém bloqueio a campos extras de liberação", () => {
  const parser = readFileSync(new URL("../lib/process-status-input.ts", import.meta.url), "utf8");
  assert.match(parser, /Object\.keys\(body\)\.some\(key=>!\["status","status_anterior"\]\.includes\(key\)\)/);
});
