const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ts=require('typescript');
const src=ts.transpileModule(fs.readFileSync('lib/client-write.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
let checks=0;
function load(fail){const calls=[],client={query:async(sql,values)=>{calls.push({sql,values});if(sql==='UPDATE fixture'&&fail)throw fail;return {rowCount:1,rows:[{id:'fixture'}]}},release:()=>calls.push({sql:'RELEASE'})};const exports={};vm.runInNewContext(src,{exports,require:()=>({db:{connect:async()=>client}}),Response});return {api:exports,calls}}
(async()=>{
 const good=load();const result=await good.api.escreverCliente('UPDATE fixture',['own']);
 assert.equal(result.rowCount,1);assert.deepEqual(good.calls.map(c=>c.sql),['BEGIN',"SET LOCAL lock_timeout='3s'",'UPDATE fixture','COMMIT','RELEASE']);assert.deepEqual(good.calls[2].values,['own']);checks++;
 const error={code:'55P03'},bad=load(error);await assert.rejects(bad.api.escreverCliente('UPDATE fixture',[]),e=>e===error);assert.deepEqual(bad.calls.map(c=>c.sql),['BEGIN',"SET LOCAL lock_timeout='3s'",'UPDATE fixture','ROLLBACK','RELEASE']);checks++;
 for(const [code,status] of [['55P03',503],['40P01',503],['23503',409],['unknown',500]]){const r=good.api.erroGravacaoCliente({code,message:'SQL SECRET'});assert.equal(r.status,status);assert.equal((await r.json()).ok,false);assert.ok(!(await good.api.erroGravacaoCliente({code,message:'SQL SECRET'}).text()).includes('SQL SECRET'));checks++}
 console.log(JSON.stringify({checks,passed:checks,scope:'Mock de conexão: ordem transacional, rollback/release, passagem de parâmetros e respostas sem SQL. Não executa PostgreSQL ou HTTP.'}));
})().catch(e=>{console.error(e);process.exitCode=1});
