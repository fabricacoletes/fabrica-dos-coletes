import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
function load(file,imports,globals={}){
 const exports={};
 const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{exports,require:id=>id==='@/lib/meta-whatsapp-http'?{metaGraphFetch:globals.fetch}:imports[id],console,Map,AbortSignal,...globals});return exports;
}
const env={META_ACCESS_TOKEN:'production-fixture',META_PHONE_NUMBER_ID:'prod-phone',META_GRAPH_VERSION:'v-test',META_TEST_PHONE_NUMBER_ID:'test-phone',META_TEST_ACCESS_TOKEN:'test-fixture'};
let calls=[],success=true,httpOk=true;
const api=load('lib/meta-whatsapp.ts',{'@/lib/db':{db:{query:()=>{throw Error('A leitura independe da IA');}}}},{process:{env},fetch:async(url,opts)=>{calls.push({url,...opts});return {ok:httpOk,json:async()=>({success})};}});
let checks=0;
await api.marcarMensagemLidaWhatsapp('wamid.fixture');
assert.equal(calls[0].method,'POST');assert.equal(calls[0].headers.Authorization,'Bearer production-fixture');
assert.deepEqual(JSON.parse(calls[0].body),{messaging_product:'whatsapp',status:'read',message_id:'wamid.fixture'});checks++;
await api.marcarMensagemLidaWhatsapp('wamid.fixture','test-phone');assert.equal(calls[1].headers.Authorization,'Bearer test-fixture');assert.ok(calls[1].url.includes('/test-phone/messages'));checks++;
await assert.rejects(api.marcarMensagemLidaWhatsapp('local-id'));assert.equal(calls.length,2);checks++;
success=false;await assert.rejects(api.marcarMensagemLidaWhatsapp('wamid.fixture'));checks++;
success=true;httpOk=false;await assert.rejects(api.marcarMensagemLidaWhatsapp('wamid.fixture'));checks++;
httpOk=true;delete env.META_ACCESS_TOKEN;await assert.rejects(api.marcarMensagemLidaWhatsapp('wamid.fixture'));env.META_ACCESS_TOKEN='production-fixture';checks++;
let row={meta_message_id:'wamid.fixture',lida:null},sends=0,writes=0,fail=false,release;
const db={query:async(sql,args)=>{
 assert.equal(args[0],'message');assert.equal(args[1],'thread');
 if(sql.startsWith('SELECT')){assert.ok(sql.includes("direcao='ENTRADA'"));assert.ok(sql.includes('excluido_em IS NULL'));assert.ok(sql.includes("interval '30 days'"));return {rows:row?[row]:[]};}
 assert.ok(sql.includes('COALESCE(raw_json'));writes++;return {rows:[]};
}};
const receipt=load('lib/whatsapp-read-receipt.ts',{'@/lib/db':{db},'@/lib/meta-whatsapp':{marcarMensagemLidaWhatsapp:async(id,phone)=>{sends++;assert.equal(id,'wamid.fixture');assert.equal(phone,'prod-phone');if(fail)throw Error('provider');if(release)await release;}}});
assert.equal((await receipt.sincronizarLeituraWhatsapp('thread','message','prod-phone')).ok,true);assert.equal(sends,1);assert.equal(writes,1);checks++;
for(const value of [{meta_message_id:'wamid.fixture',lida:'already'},null,{meta_message_id:null}, {meta_message_id:'local-id'}]){row=value;await receipt.sincronizarLeituraWhatsapp('thread','message','prod-phone');assert.equal(sends,1);assert.equal(writes,1);checks++;}
row={meta_message_id:'wamid.fixture'};fail=true;assert.equal((await receipt.sincronizarLeituraWhatsapp('thread','message','prod-phone')).ok,false);assert.equal(writes,1);checks++;
fail=false;assert.equal((await receipt.sincronizarLeituraWhatsapp('thread','message','prod-phone')).ok,true);assert.equal(writes,2);checks++;
let done;release=new Promise(r=>{done=r;});const before=sends;
const a=receipt.sincronizarLeituraWhatsapp('thread','message','prod-phone'),b=receipt.sincronizarLeituraWhatsapp('thread','message','prod-phone');await Promise.resolve();done();await Promise.all([a,b]);assert.equal(sends,before+1);checks++;
const route=fs.readFileSync('app/api/whatsapp/conversas/[id]/route.ts','utf8');
assert.ok(route.indexOf('if(!session)')<route.indexOf('sincronizarLeituraWhatsapp(id,'));assert.ok(route.includes("msgs.rows.findLast((m:any)=>m.direcao==='ENTRADA')"));checks++;
console.log(JSON.stringify({result:'SUCCESS',checks,realMessages:0,productionWrites:0}));
