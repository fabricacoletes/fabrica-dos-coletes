import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("editar previsao nao reativa entregas arquivadas", () => {
  const source = readFileSync(new URL("../app/api/vendas/[id]/route.ts", import.meta.url), "utf8");
  const start = source.indexOf("UPDATE eventos_calendario\n           SET data_inicio=");
  assert.ok(start >= 0, "Atualizacao de entrega na API de vendas nao encontrada");
  const end = source.indexOf("\`", start);
  assert.ok(end > start, "Fim da consulta SQL nao encontrado");
  const sql = source.slice(start, end);
  assert.match(sql, /WHERE processo_id=\$2\s+AND origem IN \('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'\)\s+AND ativo=true\b/, "Somente eventos ativos podem ser atualizados");
});
