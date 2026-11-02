import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("calendário oculta previsões automáticas após material em loja ou entrega, sem ocultar eventos manuais", () => {
  const source = readFileSync(new URL("../app/api/calendario/route.ts", import.meta.url), "utf8");
  assert.match(source, /"e\.ativo=true"/);
  assert.match(source, /COALESCE\(e\.origem,'MANUAL'\) NOT IN \('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'\)/);
  assert.match(source, /p\.ativo=true AND p\.status NOT IN \('CANCELADA','MATERIAL_EM_LOJA','ENTREGUE'\)/);
  assert.match(source, /NOT IN \('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'\) OR \(p\.ativo=true/);
});
