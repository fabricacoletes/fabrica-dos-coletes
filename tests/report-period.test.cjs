const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ts=require(process.env.FDC_TEST_TYPESCRIPT||"typescript");
function compile(path){return ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText}
function helper(){const exports={};vm.runInNewContext(compile("lib/report-period.ts"),{exports,Date,Intl});return exports}
function load(session,options={}){
 const period=helper(),finance={},fiscal={},sales={};vm.runInNewContext(compile("lib/report-finance-query.ts"),{exports:finance});vm.runInNewContext(compile("lib/report-fiscal-query.ts"),{exports:fiscal});vm.runInNewContext(compile("lib/report-sales-query.ts"),{exports:sales});let schemas=0,queries=0;const params=[],exports={};
 vm.runInNewContext(compile("app/api/relatorios/route.ts"),{exports,Request,Response,URL,require(name){
 if(name==="@/lib/report-period")return period;
 if(name==="@/lib/report-finance-query")return finance;
 if(name==="@/lib/report-fiscal-query")return fiscal;
 if(name==="@/lib/report-sales-query")return sales;
 if(name==="@/lib/auth")return {getSession:async()=>session};
 if(name.includes("ensure-"))return {ensureFinanceSchema:async()=>{schemas++;if(options.schemaError)throw Error("private schema")},ensureFiscalSchema:async()=>{schemas++}};
 if(name==="@/lib/db")return {db:{query:async(sql,values)=>{queries++;params.push(values);if(options.queryError)throw Error("private SQL");return {rows:[]}}}};
 throw Error(name);
 }});
 return {run:q=>exports.GET(new Request("http://fixture/api/relatorios"+(q?"?"+q:""))),counts:()=>({schemas,queries}),params};
}
test("Relatórios: datas civis reais e bissextos",()=>{const h=helper();for(const d of ["2024-02-29","2000-02-29","2026-10-13"])assert.equal(h.validReportDate(d),true);for(const d of ["2026-02-29","1900-02-29","2026-04-31","2026-00-01","2026-13-01","0000-01-01","","2026-1-01"])assert.equal(h.validReportDate(d),false)});
test("Relatórios: período comercial inclui último dia em UTC-03",()=>{const h=helper(),p=h.reportPeriodFromDates("2026-10-01","2026-10-13");assert.equal(p.inicio,"2026-10-01T00:00:00-03:00");assert.equal(p.fim,"2026-10-14T00:00:00-03:00");assert.equal(Date.parse(p.fim)-Date.parse(p.inicio),13*86400000)});
test("Relatórios: virada de mês/ano e bissexto",()=>{const h=helper();assert.equal(h.reportPeriodFromDates("2024-02-29","2024-02-29").fim,"2024-03-01T00:00:00-03:00");assert.equal(h.reportPeriodFromDates("2026-12-31","2026-12-31").fim,"2027-01-01T00:00:00-03:00")});
test("Relatórios: data vazia, invertida e limite de ano são erros claros",()=>{const h=helper();assert.throws(()=>h.reportPeriodFromDates("","2026-10-13"),/Informe/);assert.throws(()=>h.reportPeriodFromDates("2026-10-14","2026-10-13"),/posterior/);assert.throws(()=>h.reportPeriodFromDates("9999-12-31","9999-12-31"),/intervalo/)});
test("Relatórios: sem sessão retorna401 antes de esquema/banco",async()=>{const h=load(null);assert.equal((await h.run("inicio=bad")).status,401);assert.deepEqual(h.counts(),{schemas:0,queries:0})});
test("Relatórios: limites inválidos não chegam ao PostgreSQL",async()=>{const h=load({userId:"FICTICIO"});for(const q of ["inicio=","fim=","inicio=bad","inicio=2026-02-30T00:00:00Z","fim=2026-10-13T24:00:00Z","inicio=2026-10-13T00:00:00","inicio=2026-10-13T00:00:00Z&fim=2026-10-13T00:00:00Z","inicio=2026-10-14T00:00:00Z&fim=2026-10-13T00:00:00Z","inicio=2026-10-13T00:00:00Z&inicio=2026-10-14T00:00:00Z"]){const r=await h.run(q);assert.equal(r.status,400);assert.equal((await r.json()).ok,false)}assert.deepEqual(h.counts(),{schemas:0,queries:0})});
test("Relatórios: consulta válida passa limites como parâmetros",async()=>{const h=load({userId:"FICTICIO"}),q=new URLSearchParams(helper().reportPeriodFromDates("2026-10-01","2026-10-13"));const r=await h.run(q.toString());assert.equal(r.status,200);assert.deepEqual(h.counts(),{schemas:2,queries:7});assert.deepEqual(Array.from(h.params[0]),["2026-10-01T00:00:00-03:00","2026-10-14T00:00:00-03:00"])});
test("Relatórios: consulta sem filtros permanece compatível",async()=>{const h=load({userId:"FICTICIO"});assert.equal((await h.run("")).status,200);assert.deepEqual(h.counts(),{schemas:2,queries:7})});
test("Relatórios: erro de consulta retorna503 sem detalheSQL",async()=>{const h=load({userId:"FICTICIO"},{queryError:true}),r=await h.run("");assert.equal(r.status,503);assert.ok(!(await r.text()).includes("private"))});
test("Relatórios: erro de esquema retorna503 sem executar consultas",async()=>{const h=load({userId:"FICTICIO"},{schemaError:true}),r=await h.run("");assert.equal(r.status,503);assert.ok(!(await r.text()).includes("private"));assert.equal(h.counts().queries,0)});

