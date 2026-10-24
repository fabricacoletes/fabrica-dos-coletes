import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rotas = [
  "app/api/processos/[id]/status/route.ts",
  "app/api/vendas/[id]/route.ts",
];

for (const rota of rotas) {
  test(`Marcar ENTREGUE conclui a entrega no Calendário em ${rota}`, () => {
    const codigo = readFileSync(rota, "utf8");
    assert.match(codigo, /novoStatus\s*===\s*"ENTREGUE"/);
    assert.match(codigo, /UPDATE eventos_calendario[\s\S]*?SET concluido=true/);
    assert.match(codigo, /WHERE processo_id=\$1 AND ativo=true AND concluido=false/);
    assert.match(codigo, /origem IN \('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'\)/);
  });
}
