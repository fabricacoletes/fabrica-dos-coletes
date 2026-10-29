import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{selecionarMensagemOriginal:match}=require('../whatsapp-profile-service/recover-message.cjs');
const phone='5571999999999',timestamp=1793257200;
const original={id:'web-original',from:phone,timestamp,body:'Gostaria de conhecer o catálogo de produtos.',type:'chat',fromMe:false};let checks=0;
assert.equal(match([original],phone,timestamp).message.text,original.body);checks++;
for(const altered of [{from:'5511999999999'},{timestamp:timestamp+1},{fromMe:true},{type:'image'},{isStatus:true},{body:''}]){assert.equal(match([{...original,...altered}],phone,timestamp).ok,false);checks++;}
assert.equal(match([original,{...original,id:'second'}],phone,timestamp).reason,'AMBIGUA');checks++;
function load(file,mocks={},globals={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>mocks[id],Response,AbortSignal,Date,console,...globals});return exports;}
const info=load('lib/whatsapp-unsupported.ts');assert.equal(info.textoOriginalRecebido({referral:{body:'Texto publicitário'}}),null);assert.equal(info.textoOriginalRecebido({text:{body:'Cliente real'}}),'Cliente real');checks+=2;
assert.equal(info.detalhesMensagemIndisponivel({errors:[{code:131060}]}).codigo,131060);checks++;
async function run({manual=null,session=true,deleted=false,kind='UNSUPPORTED',raw={},provider={},httpOk=true}={}){
 const writes=[];let calls=0;
 const row={id:'message',thread_id:'thread',tipo:kind,raw_json:{from:phone,timestamp,...raw},wa_id:phone};
 const db={query:async(sql,args)=>{if(sql.startsWith('SELECT'))return {rows:deleted?[]:[row]};writes.push({sql,args});return {rows:[{thread_id:'thread'}],rowCount:1};}};
 const recovery=load('lib/whatsapp-message-recovery.ts',{'@/lib/auth':{getSession:async()=>session?{userId:"seller"}:null},'@/lib/db':{db},'@/lib/whatsapp-unsupported':info},{process:{env:{WHATSAPP_PROFILE_SERVICE_URL:'http://worker',WHATSAPP_RECOVERY_TOKEN:'fixture'}},fetch:async()=>{calls++;return {ok:httpOk,json:async()=>provider};}});
 const route=load('app/api/whatsapp/mensagens/[id]/recuperar/route.ts',{'@/lib/auth':{getSession:async()=>session?{userId:"seller"}:null},'@/lib/whatsapp-message-recovery':recovery});
 const response=await route.POST({json:async()=>manual||{}}, {params:Promise.resolve({id:'message'})});return {response,writes,calls};
}
const found={ok:true,message:{id:'web-original',from:phone,timestamp,text:original.body}};
let r=await run({provider:found});assert.equal(r.response.status,200);assert.equal(r.writes[0].args[1],original.body);assert.equal(r.writes.length,2);checks++;
r=await run({raw:{text:{body:'Original recebido'}}});assert.equal(r.calls,0);assert.equal(r.writes[0].args[1],'Original recebido');checks++;
for(const opts of [{session:false},{deleted:true},{raw:{from:'5511999999999'}},{raw:{timestamp:null}},{provider:{ok:false,reason:'AMBIGUA'}},{provider:{...found,message:{...found.message,from:'5511999999999'}}},{provider:{...found,message:{...found.message,timestamp:timestamp+1}}}]){r=await run(opts);assert.equal(r.writes.length,0);assert.ok(r.response.status>=400);checks++;}
r=await run({kind:'TEXT'});assert.equal(r.calls,0);assert.equal(r.writes.length,0);checks++;
r=await run({manual:{fonte:'CONFERENCIA_MANUAL_WHATSAPP_WEB',texto:'Texto confirmado no print'}});assert.equal(r.calls,0);assert.equal(r.writes[0].args[1],'Texto confirmado no print');assert.ok(r.writes[0].args[2].includes('CONFERENCIA_MANUAL_WHATSAPP_WEB'));checks++;
r=await run({manual:{fonte:'CONFERENCIA_MANUAL_WHATSAPP_WEB',texto:''}});assert.equal(r.writes.length,0);assert.equal(r.response.status,400);checks++;
console.log(JSON.stringify({result:'SUCCESS',checks,customerMessages:0,productionWrites:0}));
