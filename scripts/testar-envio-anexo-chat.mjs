import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import assert from 'node:assert/strict';
const source=ts.transpileModule(fs.readFileSync('app/api/whatsapp/conversas/[id]/anexos/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
async function run(name,type,{confirmed=true,authenticated=true}={}){
 const sent=[],writes=[],read=[];
 const db={query:async(sql,args)=>{if(sql.startsWith('SELECT t.wa_id'))return {rows:[{wa_id:'fixture',phone_number_id:'fixture',cliente_ativo:true}]};writes.push({sql,args});return {rows:[]};}};
 const send=async payload=>{sent.push(payload);return {messages:confirmed?[{id:'fixture-confirmed'}]:[],media_id:'fixture-media'};};
 const mocks={
 '@/lib/db':{db},'@/lib/auth':{getSession:async()=>authenticated?{userId:'fixture',nome:'Fixture'}:null},
 '@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:async()=>{}},
 '@/lib/whatsapp-ownership':{ensureWhatsappOwnershipSchema:async()=>{},assumirParaEnvio:async()=>{}},
 '@/lib/meta-whatsapp':{enviarDocumentoWhatsapp:send,enviarMidiaWhatsapp:send},
 '@/lib/whatsapp-unread':{ultimaEntradaParaLeitura:async()=>'seen',marcarConversaLidaAte:async(...a)=>read.push(a)}
 };
 const exports={};vm.runInNewContext(source,{exports,require:p=>{assert.ok(p in mocks,p);return mocks[p]},File,Buffer,Response});
 const form=new FormData();form.append('arquivo',new File(['fixture'],name,{type}));
 const r=await exports.POST(new Request('https://fixture.test',{method:'POST',body:form}),{params:Promise.resolve({id:'thread'})});
 return {r,sent,writes,read};
}
let checks=0;
for(const [name,type] of [['foto.jpg','image/jpeg'],['video.mp4','video/mp4'],['documento.pdf','application/pdf'],['audio.m4a','audio/mp4']]){
 const x=await run(name,type);assert.equal(x.r.status,200);assert.equal(x.sent.length,1);assert.equal(x.read.length,1);assert.equal(x.read[0][1],'seen');
 assert.ok(x.writes.some(w=>w.sql.includes('INSERT INTO whatsapp_thread_mensagens')));checks++;
}
for(const opts of [{confirmed:false},{authenticated:false}]){
 const x=await run('foto.jpg','image/jpeg',opts);assert.ok(x.r.status>=400);assert.equal(x.read.length,0);assert.equal(x.writes.length,0);checks++;
}
const x=await run('programa.exe','application/octet-stream');assert.equal(x.r.status,400);assert.equal(x.sent.length,0);checks++;
console.log(JSON.stringify({checks,result:'SUCCESS',realMessages:0,productionWrites:0}));
