import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,access,unlink} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const root=await mkdtemp(path.join(tmpdir(),'fdc-cat-delete-'));
const catalogo=path.join(root,'whatsapp-catalogo');
const outside=path.join(root,'preservar.txt');
const candidate=path.join(catalogo,'midia.png');
let storedPath=candidate,deletions=0,session=true,failDelete=false,failUnlink=false;
const db={async query(sql){if(sql.includes('CREATE TABLE IF NOT EXISTS whatsapp_catalogo_midias'))return {rowCount:0,rows:[]};if(sql.includes('SELECT arquivo_path'))return {rowCount:1,rows:[{arquivo_path:storedPath}]};if(sql.includes('DELETE FROM')){deletions++;if(failDelete)throw Error('falha de banco');return {rowCount:1,rows:[{id:'fake'}]}}throw Error('SQL inesperado '+sql.slice(0,60))}};
const modules={
 '@/lib/private-file-storage':{writeStoredFile:()=>{throw Error('DELETE must not write files');}},'@/lib/db':{db},'@/lib/auth':{getSession:async()=>session},'crypto':{randomUUID:()=> 'fake'},'fs/promises':{mkdir:async()=>{},unlink:async file=>{if(failUnlink)throw Object.assign(Error('falha de disco'),{code:'EACCES'});return unlink(file)},writeFile:async()=>{}},'path':path};
const exports={};
vm.runInNewContext(ts.transpileModule(readFileSync('app/api/whatsapp/catalogo/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,{exports,process:{env:{UPLOAD_DIR:root}},Response,require:n=>{if(n in modules)return modules[n];throw Error('Módulo inesperado: '+n)}});
const call=()=>exports.DELETE(new Request('http://localhost/api/whatsapp/catalogo',{method:'DELETE',body:JSON.stringify({id:'fake'})}));
try{
 await (await import('node:fs/promises')).mkdir(catalogo,{recursive:true});
 await writeFile(outside,'protegido');
 await writeFile(candidate,'midia');
 storedPath=outside;let r=await call();assert.equal(r.status,409);assert.equal(deletions,0);assert.equal(await readFile(outside,'utf8'),'protegido');
 storedPath=path.join(catalogo,'..','preservar.txt');r=await call();assert.equal(r.status,409);assert.equal(deletions,0);
 storedPath=candidate;session=false;r=await call();assert.equal(r.status,401);assert.equal(deletions,0);session=true;
 failUnlink=true;r=await call();assert.equal(r.status,503);assert.equal(deletions,0);assert.equal(await readFile(candidate,'utf8'),'midia');failUnlink=false;
 await rm(candidate);r=await call();assert.equal(r.status,200);assert.equal(deletions,1);
 await writeFile(candidate,'midia');
 r=await call();assert.equal(r.status,200);assert.equal(deletions,2);await assert.rejects(access(candidate));
 assert.equal(await readFile(outside,'utf8'),'protegido');
 console.log('CATALOGO_DELETE_ISOLADO: 6 cenarios aprovados');
}finally{await rm(root,{recursive:true,force:true});console.log('CATALOGO_DELETE_LIMPEZA: SUCCESS')}
