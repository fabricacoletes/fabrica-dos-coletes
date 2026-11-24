import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';
const source=ts.transpileModule(fs.readFileSync('app/api/whatsapp/midia/[id]/route.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const bytes=Buffer.from('0123456789');let checks=0;
async function request({range,code='ENOSPC',path=null,authenticated=true}={}){
 const mocks={
  '@/lib/private-file-storage':{readStoredFile:async()=>{if(code){throw Object.assign(Error(code),{code});}return bytes;}},
  '@/lib/db':{db:{query:async sql=>{assert.ok(sql.startsWith('\n    SELECT'));return {rowCount:1,rows:[{id:'m',thread_id:'t',tipo:'AUDIO',mime_type:'audio/ogg',media_id:'meta-id',media_path:path,raw_json:{}}]};}}},
  '@/lib/auth':{getSession:async()=>authenticated?{userId:'u'}:null},
  '@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:async()=>{}},
  '@/lib/meta-whatsapp-media':{baixarMidiaWhatsapp:async()=>{throw Object.assign(Error(code),{code});},obterConteudoMidiaWhatsapp:async id=>{assert.equal(id,'meta-id');return {bytes,mimeType:'audio/ogg',filename:null};}}
 };
 const exports={};vm.runInNewContext(source,{exports,require:id=>mocks[id],Buffer,Response,console});
 return exports.GET(new Request('https://erp.test/api/audio',{headers:range?{range}:{}}),{params:Promise.resolve({id:'m'})});
}
for(const code of ['ENOSPC','EDQUOT']){const r=await request({code});assert.equal(r.status,200);assert.equal(await r.text(),'0123456789');checks+=2;}
for(const [range,status,expected] of [['bytes=2-5',206,'2345'],['bytes=7-',206,'789'],['bytes=-3',206,'789'],['bytes=15-',416,''],['bytes=5-2',416,''],['bytes=0-1,4-5',416,'']]){
 const r=await request({range});assert.equal(r.status,status);assert.equal(await r.text(),expected);checks+=2;
}
const missing=await request({path:'/cache/old.ogg',code:'ENOENT'});assert.equal(missing.status,200);checks++;
const cached=await request({path:'/cache/current.ogg',code:null,range:'bytes=0-1'});assert.equal(cached.status,206);assert.equal(await cached.text(),'01');checks+=2;
assert.equal((await request({authenticated:false})).status,401);checks++;
console.log(JSON.stringify({checks,messagesSent:0,productionWrites:0}));
