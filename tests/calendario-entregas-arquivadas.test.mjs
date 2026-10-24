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

test("editar previsao de venda em producao cria entrega somente se nunca existiu", () => {
  const source = readFileSync(new URL("../app/api/vendas/[id]/route.ts", import.meta.url), "utf8");
  const start = source.indexOf("// Recriar apenas uma entrega que nunca existiu");
  assert.ok(start >= 0, "Protecao para entrega ausente nao encontrada");
  const end = source.indexOf("const pago=await client.query", start);
  assert.ok(end > start, "Fim da protecao nao encontrado");
  const block = source.slice(start, end);
  assert.match(block, /temDataPrevista && novaDataPrevista && atual\.rows\[0\]\.data_inicio_producao/, "Somente vendas iniciadas e com previsao podem criar evento");
  assert.match(block, /\["PRENSA","COSTURA","MATERIAL_EM_LOJA"\]/, "Nao criar entrega em vendas ainda nao iniciadas ou ja entregues");
  assert.match(block, /INSERT INTO eventos_calendario[\s\S]*WHERE NOT EXISTS \([\s\S]*WHERE processo_id=\$5 AND origem IN \('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'\)/, "Nao duplicar evento existente");
  assert.doesNotMatch(block, /WHERE processo_id=\$5 AND origem IN \('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'\)\s+AND ativo=true/, "Evento arquivado deve impedir recriacao");
  assert.match(block, /restaurarPrevisaoAutomatica \? "ENTREGA_AUTOMATICA" : "ENTREGA_AJUSTADA"/, "Classificar origem da previsao");
});
