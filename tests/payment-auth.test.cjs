const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
function load(route){
 const source=fs.readFileSync(path.join(__dirname,'..',route),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 let queries=0;const exports={};
 vm.runInNewContext(code,{exports,Response,Request,console,process,require(name){
  if(name==='@/lib/auth')return {getSession:async()=>null};
  if(name==='@/lib/db')return {db:{query:()=>{queries++;throw Error('Banco não deve ser acessado');},connect:()=>{queries++;throw Error('Banco não deve ser acessado');}}};
  if(name.startsWith('@/lib/'))return {};
  return require(name);
 }});
 return {exports,queries:()=>queries};
}
for(const [route,method] of [
 ['app/api/processos/[id]/pagamentos/route.ts','GET'],
 ['app/api/processos/[id]/pagamentos/route.ts','POST'],
 ['app/api/processos/[id]/pagamentos/[pagamentoId]/comprovante/route.ts','GET']
])test(`${method} ${route}: sem sessão retorna 401 antes de acessar banco`,async()=>{
 const handler=load(route);
 const response=await handler.exports[method](new Request('http://homologacao.test/'),{params:Promise.resolve({id:'invalido',pagamentoId:'invalido'})});
 assert.equal(response.status,401);assert.equal(handler.queries(),0);
});
