import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import assert from 'node:assert/strict';
const source=ts.transpileModule(fs.readFileSync('app/api/whatsapp/respostas/[id]/arquivo/route.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
let checks=0;
for(const code of ['ENOSPC','EDQUOT','EACCES',null]){
 const removed=[],updates=[];
 const mocks={crypto:{randomUUID:()=> 'new-upload'},path:{default:(await import('node:path')).default},
 'fs/promises':{mkdir:async()=>{},writeFile:async()=>{if(code)throw Object.assign(Error('write failed'),{code});},unlink:async path=>removed.push(path)},
 '@/lib/db':{db:{query:async(sql,args)=>{if(sql.trim().startsWith('SELECT'))return {rowCount:1,rows:[{id:'cmd',arquivo_path:'/uploads/previous.jpg'}]};updates.push(args);return {rowCount:1,rows:[]};}}},
 '@/lib/auth':{getSession:async()=>({userId:'u'})},'@/lib/ensure-whatsapp-automation-schema':{ensureWhatsappAutomationSchema:async()=>{}}};
 const exports={};vm.runInNewContext(source,{exports,require:id=>mocks[id],process:{env:{UPLOAD_DIR:'/uploads'}},Buffer,File,Response});
 const form=new FormData();form.set('arquivo',new File(['image'],'dryfit.jpg',{type:'image/jpeg'}));
 const r=await exports.POST(new Request('https://erp.test/upload',{method:'POST',body:form}),{params:Promise.resolve({id:'cmd'})});
 const body=await r.json();
 if(code){assert.equal(r.status,code==='EACCES'?500:507);assert.equal(updates.length,0);assert.ok(!removed.includes('/uploads/previous.jpg'));assert.ok(body.erro.includes('preservado'));checks+=4;}
 else{assert.equal(r.status,200);assert.equal(updates.length,1);assert.deepEqual(removed,['/uploads/previous.jpg']);checks+=3;}
}
console.log(JSON.stringify({checks,productionWrites:0,messagesSent:0}));
