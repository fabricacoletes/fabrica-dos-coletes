import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, dependencies = {}) {
  const source = fs.readFileSync(path, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, Response, require(name) {
    if (!(name in dependencies)) throw new Error(`Dependência não isolada: ${name}`);
    return dependencies[name];
  } }, { filename: path });
  return exports;
}

const provider = load("lib/fiscal/provider.ts");
let checks = 0;
function check(description, actual, expected) {
  assert.equal(actual, expected, description);
  checks++;
  console.log(`OK ${description}`);
}
for (const provedor of ["GENERIC", "ULTIMA_GESTAO", "", "provedor-inventado"]) {
  const config = provider.fiscalConnectionStatus({ provedor, conectado: true });
  check(`${provedor || "vazio"}: não declara integração inexistente`, config.integracao_disponivel, false);
  check(`${provedor || "vazio"}: flag não libera conexão`, config.conectado, false);
}
check("configuração ausente fica desconectada", provider.fiscalConnectionStatus().conectado, false);

let authenticated = true;
let queries = [];
const db = { async query(sql) {
  queries.push(sql);
  if (sql.includes("FROM fiscal_configuracao")) return { rows: [{ provedor: "GENERIC", ambiente: "HOMOLOGACAO", conectado: true }] };
  if (sql.includes("FROM fiscal_documentos")) return { rowCount: 1, rows: [{ status: "RASCUNHO" }] };
  return { rows: [] };
} };
const dependencies = {
  "@/lib/db": { db },
  "@/lib/auth": { getSession: async () => authenticated ? { userId: "ficticio" } : null },
  "@/lib/ensure-fiscal-schema": { ensureFiscalSchema: async () => {} },
  "@/lib/ensure-company-schema": { ensureCompanySchema: async () => {} },
  "@/lib/fiscal/provider": provider,
};
const configRoute = load("app/api/fiscal/configuracao/route.ts", dependencies);
const response = await configRoute.GET();
check("GET não apresenta flag antiga como conexão real", (await response.json()).conectado, false);
for (const provedor of ["GENERIC", "ULTIMA_GESTAO", "qualquer-api"]) {
  queries = [];
  const result = await configRoute.PUT(new Request("https://example.invalid", { method: "PUT", body: JSON.stringify({ provedor, conectado: true }) }));
  check(`PUT impede ativação sem adaptador: ${provedor}`, result.status, 409);
  check("ativação recusada não altera banco", queries.length, 0);
}
const transmit = load("app/api/fiscal/[id]/transmitir/route.ts", dependencies);
queries = [];
const blocked = await transmit.POST(new Request("https://example.invalid", { method: "POST" }), { params: Promise.resolve({ id: "ficticio" }) });
check("transmissão com flag forjada é bloqueada", blocked.status, 409);
check("rascunho bloqueado não muda status no banco", queries.some(sql => /UPDATE|INSERT|DELETE/i.test(sql)), false);
authenticated = false;
queries = [];
check("configuração exige sessão", (await configRoute.GET()).status, 401);
check("ativação exige sessão", (await configRoute.PUT(new Request("https://example.invalid", { method: "PUT" }))).status, 401);
check("transmissão exige sessão", (await transmit.POST(new Request("https://example.invalid", { method: "POST" }), { params: Promise.resolve({ id: "ficticio" }) })).status, 401);
check("sem sessão não consulta banco", queries.length, 0);
console.log(`${checks} verificações fiscais aprovadas. Sem rede, certificados ou banco real.`);
