const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
function load(session){let queries=0,schemas=0;const exports={};
 const helper={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/company-input.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:helper});
 const code=ts.transpileModule(fs.readFileSync('app/api/configuracoes/empresa/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports,Response,Request,require(name){if(name==='@/lib/company-input')return helper;if(name==='@/lib/auth')return{getSession:async()=>session};if(name==='@/lib/db')return{db:{query:async()=>{queries++;return{rows:[]}}}};if(name==='@/lib/ensure-company-schema')return{ensureCompanySchema:async()=>{schemas++}};if(name==='@/lib/phone')return{formatPhone:value=>value};throw Error(name)}});
 return{handler:exports.PUT,counts:()=>({queries,schemas})};
}
test('PUT empresa sem sessão não acessa esquema ou banco',async()=>{const h=load(null);assert.equal((await h.handler(new Request('http://fixture',{method:'PUT',body:'{}'}))).status,401);assert.deepEqual(h.counts(),{queries:0,schemas:0})});
test('PUT empresa rejeita JSON inválido e tipos antes do banco',async()=>{const h=load({userId:'FICTICIO'});for(const raw of ['{','null','[]','true','1','"texto"','{}','{"desconhecido":"x"}','{"nome_fantasia":true}','{"whatsapp":{}}'])assert.equal((await h.handler(new Request('http://fixture',{method:'PUT',body:raw}))).status,400);assert.deepEqual(h.counts(),{queries:0,schemas:0})});
test('PUT empresa válido conserva caminho de gravação',async()=>{const h=load({userId:'FICTICIO'});assert.equal((await h.handler(new Request('http://fixture',{method:'PUT',body:'{"nome_fantasia":"FICTICIO"}'}))).status,200);assert.deepEqual(h.counts(),{queries:1,schemas:1})});
