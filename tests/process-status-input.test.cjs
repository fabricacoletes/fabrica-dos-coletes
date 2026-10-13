const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ts=require(process.env.FDC_TEST_TYPESCRIPT||"typescript");
function compiled(path){return ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText}
function load(session){
 const parser={};vm.runInNewContext(compiled("lib/process-status-input.ts"),{exports:parser});
 let schemas=0,connections=0;const exports={};
 vm.runInNewContext(compiled("app/api/processos/[id]/status/route.ts"),{exports,Response,require(name){
 if(name==="@/lib/process-status-input")return parser;
 if(name==="@/lib/client-validation")return {clienteIdValido:id=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)};
 if(name==="@/lib/auth")return {getSession:async()=>session};
 if(name==="@/lib/ensure-process-lifecycle-schema")return {ensureProcessLifecycleSchema:async()=>{schemas++}};
 if(name==="@/lib/db")return {db:{connect:async()=>{connections++;throw Error("FDC_TEST_VALIDATION_PASSED")}}};
 return {};
 }});
 return {run:(raw,id="00000000-0000-0000-0000-000000000001")=>exports.POST(new Request("http://fixture",{method:"POST",body:raw}),{params:Promise.resolve({id})}),counts:()=>({schemas,connections})};
}
test("Status: sem sessão não lê corpo nem banco",async()=>{const h=load(null);assert.equal((await h.run("{","bad")).status,401);assert.deepEqual(h.counts(),{schemas:0,connections:0})});
test("Status: IDs malformados falham antes de esquema/banco",async()=>{const h=load({userId:"FICTICIO"});for(const id of ["bad","1","00000000-0000-0000-0000-00000000000Z"]){const r=await h.run('{"status":"CANCELADA"}',id);assert.equal(r.status,400);assert.equal((await r.json()).erro,"Identificador de processo inválido.")}assert.deepEqual(h.counts(),{schemas:0,connections:0})});
test("Status: JSON e corpos não objetos rejeitados antes de banco",async()=>{const h=load({userId:"FICTICIO"});for(const raw of ["{","null","[]","true","1",'"texto"']){const r=await h.run(raw);assert.equal(r.status,400);assert.equal((await r.json()).erro,"Dados de status inválidos.")}assert.deepEqual(h.counts(),{schemas:0,connections:0})});
test("Status: tipos e estados inválidos não acessam banco",async()=>{const h=load({userId:"FICTICIO"});for(const status of [undefined,null,true,1,{},[],"INVALIDO"]){const r=await h.run(JSON.stringify({status}));assert.equal(r.status,400);assert.equal((await r.json()).erro,"Status inválido.")}assert.deepEqual(h.counts(),{schemas:0,connections:0})});
test("Status: campo desconhecido não é silenciosamente ignorado",async()=>{const h=load({userId:"FICTICIO"});const r=await h.run('{"status":"CANCELADA","extra":true}');assert.equal(r.status,400);assert.equal((await r.json()).erro,"Campo não permitido na alteração de status.");assert.deepEqual(h.counts(),{schemas:0,connections:0})});
test("Status: anterior inválido falha sem esquema/banco",async()=>{const h=load({userId:"FICTICIO"});for(const status_anterior of [null,true,1,{},[],"INVALIDO"]){const r=await h.run(JSON.stringify({status:"CANCELADA",status_anterior}));assert.equal(r.status,400);assert.equal((await r.json()).erro,"Status anterior inválido.")}assert.deepEqual(h.counts(),{schemas:0,connections:0})});
test("Status: campos válidos preservam avanço ao handler",async()=>{const h=load({userId:"FICTICIO"});await assert.rejects(h.run('{"status":"cancelada","status_anterior":"costura"}'),/FDC_TEST_VALIDATION_PASSED/);assert.deepEqual(h.counts(),{schemas:1,connections:1})});
test("Status: legado válido sem anterior permanece permitido",async()=>{const h=load({userId:"FICTICIO"});await assert.rejects(h.run('{"status":"CANCELADA"}'),/FDC_TEST_VALIDATION_PASSED/);assert.deepEqual(h.counts(),{schemas:1,connections:1})});
