import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as crypto from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
function load(file,mods,extra={}){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{exports,Buffer,AbortSignal,console,...extra,require:n=>{assert.ok(n in mods,n);return mods[n];}});return exports;}
let responses=[],requests=0;
const secret='private-token-and-url';
const media=load('lib/meta-whatsapp-media.ts',{'node:fs/promises':{},'node:path':path,'node:crypto':crypto,'@/lib/private-file-storage':{}},{process:{env:{META_ACCESS_TOKEN:secret,META_GRAPH_VERSION:'v-test'}},fetch:async()=>{requests++;const response=responses.shift();if(response instanceof Error)throw response;assert.ok(response,'Unexpected network call');return response;}});
let checks=0;
for(const [status,code] of [[401,'ACESSO_META'],[403,'ACESSO_META'],[404,'ORIGEM_INDISPONIVEL'],[429,'LIMITE_META'],[500,'ORIGEM_INDISPONIVEL']]){
 responses=[{ok:false,status,json:async()=>({error:{message:secret}})}];
 await assert.rejects(media.obterConteudoMidiaWhatsapp('fixture'),e=>e.mediaFailure===code&&!e.message.includes(secret));checks++;
}
responses=[new Error(secret)];await assert.rejects(media.obterConteudoMidiaWhatsapp('fixture'),e=>e.mediaFailure==='REDE_TIMEOUT'&&!e.message.includes(secret));checks++;
responses=[{ok:true,status:200,json:async()=>({url:'https://fixture.invalid/'+secret})},{ok:false,status:410}];
await assert.rejects(media.obterConteudoMidiaWhatsapp('fixture'),e=>e.mediaFailure==='DOWNLOAD_INDISPONIVEL'&&!e.message.includes(secret));checks++;
const env={UPLOAD_DIR:'/isolated-fixture'};
let row,failSave=false,failRead=false,updates=[],remoteError=null;
const query=async(sql,args)=>{
 if(sql.includes('pg_try_advisory_lock'))return {rows:[{locked:true}]};
 if(sql.includes('SELECT m.*,q.tentativas'))return {rows:[row]};
 if(sql.includes('UPDATE whatsapp_media_preservation'))updates.push({sql,args});
 return {rows:[],rowCount:0};
};
const preservation=load('lib/whatsapp-preservation.ts',{
 '@/lib/db':{db:{query,connect:async()=>({query,release(){}})}},
 '@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:async()=>{}},
 '@/lib/private-file-storage':{ensureStorageSchema:async()=>{},storageConfigured:()=>false,managedPath:()=>true,writeStoredFile:async()=>{if(failSave)throw Error(secret);},readStoredFile:async()=>failRead?Buffer.from('changed'):Buffer.from('original')},
 '@/lib/meta-whatsapp-media':{obterConteudoMidiaWhatsapp:async()=>{if(remoteError)throw remoteError;return {bytes:Buffer.from('original'),mimeType:'image/png'};}},
 'node:crypto':crypto,'node:path':path,'node:fs/promises':{mkdir:async()=>{}},
},{process:{env}});
for(const [kind,expected] of [['provider','ACESSO_META'],['missing','ORIGEM_AUSENTE'],['pdf','PDF_INVALIDO'],['save','GRAVACAO'],['integrity','INTEGRIDADE'],['unknown','ORIGEM_INDISPONIVEL']]){
 row={id:'fixture',tipo:'IMAGE',media_id:kind==='missing'?null:'original-id',raw_json:kind==='pdf'?{pdf_base64:Buffer.from('invalid').toString('base64')}:{},tentativas:0};
 remoteError=kind==='provider'?Object.assign(Error(secret),{mediaFailure:'ACESSO_META'}):kind==='unknown'?Object.assign(Error(secret),{mediaFailure:secret}):null;
 failSave=kind==='save';failRead=kind==='integrity';updates=[];
 const r=await preservation.preservarMidiasWhatsapp(1);assert.equal(r.failed,1);assert.equal(r.saved,0);
 assert.equal(updates.length,1);assert.equal(updates[0].args[2],'['+expected+'] Nova tentativa agendada.');assert.ok(!JSON.stringify(updates).includes(secret));checks++;
}
row={id:'fixture',tipo:'IMAGE',media_id:'original-id',raw_json:{},tentativas:0};remoteError=null;failSave=false;failRead=false;updates=[];
const saved=await preservation.preservarMidiasWhatsapp(1);assert.equal(saved.saved,1);assert.equal(saved.failed,0);assert.equal(updates[0].args[0],'LOCAL');checks++;
console.log(JSON.stringify({checks,requestsSimulated:requests,realNetwork:0,result:'SUCCESS'}));
