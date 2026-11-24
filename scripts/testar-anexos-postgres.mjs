import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {readFileSync} from 'node:fs';
import * as fs from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import pg from 'pg';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.PGDATABASE,'homologacao_ci');assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool({host:process.env.PGHOST,port:5432,user:process.env.PGUSER,password:process.env.PGPASSWORD,database:'homologacao_ci',max:3});
const schema='ci_anexos_'+randomUUID().replaceAll('-',''),q='"'+schema+'"',root=await fs.mkdtemp(path.join(tmpdir(),'fdc-anexos-'));
const actor=randomUUID(),pedido=randomUUID(),outro=randomUUID();let created=false,session={userId:actor},passed=0,failInsert=false,failCommit=false,failPhoto=false,calls=0;
const db={async query(sql,args){calls++;const c=await pool.connect();try{await c.query('BEGIN');await c.query(`SET LOCAL search_path TO ${q},pg_catalog`);await c.query("SET LOCAL statement_timeout='10s'");if(failInsert&&/INSERT INTO processo_anexos/.test(sql))throw Error('CI falha ao gravar anexo');if(failPhoto&&/UPDATE clientes/.test(sql))throw Error('CI falha ao gravar foto');const r=await c.query(sql,args);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}};
db.connect=async()=>{const c=await pool.connect();return {async query(sql,args){calls++;if(sql==='BEGIN'){await c.query('BEGIN');await c.query(`SET LOCAL search_path TO ${q},pg_catalog`);return c.query("SET LOCAL statement_timeout='10s'")}if(failInsert&&/INSERT INTO processo_anexos/.test(sql))throw Error('CI falha ao gravar anexo');if(failPhoto&&/UPDATE clientes/.test(sql))throw Error('CI falha ao gravar foto');const result=await c.query(sql,args);if(sql==='COMMIT'&&failCommit)throw Error('CI resposta de commit perdida');return result},release(){c.release()}}};
let receiptValidation;
const compile=(file)=>{const exports={};const deps={'@/lib/private-file-storage':{readStoredFile:fs.readFile,writeStoredFile:fs.writeFile},'@/lib/payment-receipt':receiptValidation,crypto:{randomUUID,createHash},'fs/promises':{...fs,default:fs},path:{default:path},'@/lib/db':{db},'@/lib/auth':{getSession:async()=>session},'@/lib/ensure-client-photo-schema':{ensureClientPhotoSchema:async()=>{}}};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,File,FormData,Request,Response,Buffer,process:{env:{UPLOAD_DIR:root}},require(name){assert.ok(Object.hasOwn(deps,name),name);return deps[name]}},{filename:file});return exports};
receiptValidation=compile('lib/payment-receipt.ts');
const files=compile('app/api/processos/[id]/arquivos/route.ts'),download=compile('app/api/processos/[id]/arquivos/[arquivoId]/route.ts'),receipt=compile('app/api/processos/[id]/pagamentos/[pagamentoId]/comprovante/route.ts');
const params=id=>({params:Promise.resolve({id})}),req=new Request('http://ci.invalid/arquivo');
const upload=async(file,id=pedido)=>{const form=new FormData();form.set('arquivo',file);form.set('categoria','LAYOUT');return files.POST(new Request('http://ci.invalid/arquivo',{method:'POST',body:form}),params(id))};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR7sAAAAASUVORK5CYII=','base64');
const file=()=>new File([png],'arte-ação.png',{type:'image/png'});
const disk=async()=>{const all=await fs.readdir(root,{recursive:true,withFileTypes:true});return all.filter(x=>x.isFile()).map(x=>x.name).sort()};
const count=async()=>Number((await db.query('SELECT count(*) AS n FROM processo_anexos')).rows[0].n);
const ok=name=>{passed++;console.log('OK_ANEXOS_POSTGRES:',name)};
try{
 await pool.query(`CREATE SCHEMA ${q}`);created=true;
 await db.query('CREATE TABLE vendedores(id uuid PRIMARY KEY,nome text); CREATE TABLE processos(id uuid PRIMARY KEY,ativo boolean); CREATE TABLE pagamentos(id uuid PRIMARY KEY,processo_id uuid,comprovante_nome text,comprovante_path text)');
 await db.query('INSERT INTO vendedores VALUES($1,$2)',[actor,'CI fictício']);await db.query('INSERT INTO processos VALUES($1,true),($2,false)',[pedido,outro]);
 session=null;let beforeCalls=calls;assert.equal((await files.GET(req,params(pedido))).status,401);assert.equal(calls,beforeCalls);ok('Listagem sem sessão rejeitada antes de acessar dados');
 assert.equal((await upload(file())).status,401);assert.equal(calls,beforeCalls);ok('Upload sem sessão rejeitado');
 session={userId:actor};let response=await upload(file());assert.equal(response.status,201);const record=(await response.json()).arquivo;assert.equal(await count(),1);assert.equal((await disk()).length,1);ok('Arquivo real gravado no disco e vinculado ao pedido');
 response=await download.GET(req,{params:Promise.resolve({id:pedido,arquivoId:record.id})});assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);assert.equal(response.headers.get('cache-control'),'private, no-store');ok('Download preserva bytes e não permite cache');
 assert.equal((await download.GET(req,{params:Promise.resolve({id:outro,arquivoId:record.id})})).status,404);ok('Anexo não pode ser obtido por outro pedido');
 assert.equal((await upload(file(),outro)).status,404);assert.equal(await count(),1);assert.equal((await disk()).length,1);ok('Pedido inativo rejeitado sem gravar arquivo');
 assert.equal((await upload(new File(['x'],'invalido.txt',{type:'text/plain'}))).status,400);ok('MIME não permitido rejeitado');
 assert.equal((await upload(new File(['x'],'sem-tipo.bin'))).status,400);ok('MIME ausente rejeitado');
 assert.equal((await upload(new File([],'vazio.png',{type:'image/png'}))).status,400);ok('Arquivo vazio rejeitado');
 assert.equal((await upload(new File([new Uint8Array(20*1024*1024+1)],'grande.png',{type:'image/png'}))).status,400);assert.equal(await count(),1);assert.equal((await disk()).length,1);ok('Acima de 20 MB rejeitado sem resíduos');
 const beforeDisk=await disk();failInsert=true;
 try{response=await upload(file());assert.equal(response.status,500)}finally{failInsert=false}
 assert.equal(await count(),1);assert.deepEqual(await disk(),beforeDisk);ok('Falha de banco remove arquivo órfão');
 const stored=(await db.query('SELECT * FROM processo_anexos WHERE id=$1',[record.id])).rows[0];assert.equal(stored.enviado_por,actor);ok('Responsável pelo upload preservado');
 await fs.unlink(stored.arquivo_path);assert.equal((await download.GET(req,{params:Promise.resolve({id:pedido,arquivoId:record.id})})).status,404);ok('Arquivo perdido retorna erro controlado');
 const beforeUncertain=await count(),beforeUncertainDisk=(await disk()).length;failCommit=true;
 try{response=await upload(file());assert.equal(response.status,503);assert.equal((await response.json()).resultado_incerto,true)}finally{failCommit=false}
 assert.equal(await count(),beforeUncertain+1);assert.equal((await disk()).length,beforeUncertainDisk+1);ok('Resposta de COMMIT perdida preserva arquivo e vínculo confirmado');
 session=null;beforeCalls=calls;assert.equal((await download.GET(req,{params:Promise.resolve({id:pedido,arquivoId:record.id})})).status,401);assert.equal(calls,beforeCalls);ok('Download de anexo exige sessão');
 const payment=randomUUID(),receiptPath=path.join(root,'comprovante.png');await fs.writeFile(receiptPath,png);await db.query('INSERT INTO pagamentos VALUES($1,$2,$3,$4)',[payment,pedido,'comprovante.png',receiptPath]);
 assert.equal((await receipt.GET(req,{params:Promise.resolve({id:pedido,pagamentoId:payment})})).status,401);assert.equal(calls,beforeCalls+1);ok('Download de comprovante exige sessão');session={userId:actor};
 response=await receipt.GET(req,{params:Promise.resolve({id:pedido,pagamentoId:payment})});assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);assert.equal(response.headers.get('cache-control'),'private, no-store');ok('Comprovante preserva bytes e usa cache privado');
 assert.equal((await receipt.GET(req,{params:Promise.resolve({id:outro,pagamentoId:payment})})).status,404);ok('Comprovante vinculado ao pedido correto');

 const photo=compile('app/api/clientes/[id]/foto/route.ts'),customer=randomUUID();
 await db.query('CREATE TABLE clientes(id uuid PRIMARY KEY,foto_path text,foto_mime text,foto_url text,atualizado_em timestamptz)');await db.query('INSERT INTO clientes(id) VALUES($1)',[customer]);
 const sendPhoto=async(f)=>{const data=new FormData();data.set('foto',f);return photo.POST(new Request('http://ci.invalid/foto',{method:'POST',body:data}),params(customer))};
 session=null;assert.equal((await sendPhoto(file())).status,401);assert.equal((await photo.GET(req,params(customer))).status,401);ok('Foto exige sessão no upload e download');session={userId:actor};
 assert.equal((await sendPhoto(new File([],'vazio.png',{type:'image/png'}))).status,400);ok('Foto vazia rejeitada');
 assert.equal((await sendPhoto(new File(['x'],'texto.txt',{type:'text/plain'}))).status,400);ok('Foto com MIME proibido rejeitada');
 assert.equal((await sendPhoto(new File([new Uint8Array(5*1024*1024+1)],'grande.png',{type:'image/png'}))).status,400);ok('Foto acima de 5 MB rejeitada');
 assert.equal((await sendPhoto(file())).status,200);const oldPhoto=(await db.query('SELECT * FROM clientes WHERE id=$1',[customer])).rows[0];assert.ok(oldPhoto.foto_path.startsWith(path.join(root,'clientes')+path.sep));response=await photo.GET(req,params(customer));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);ok('Foto usa raiz configurada e preserva bytes');
 const photoFiles=await disk();failPhoto=true;try{assert.equal((await sendPhoto(new File([Buffer.concat([png,Buffer.from('nova')])],'nova.png',{type:'image/png'}))).status,500)}finally{failPhoto=false}
 assert.deepEqual((await db.query('SELECT * FROM clientes WHERE id=$1',[customer])).rows[0],oldPhoto);assert.deepEqual(await fs.readFile(oldPhoto.foto_path),png);assert.deepEqual(await disk(),photoFiles);ok('Falha no vínculo preserva foto anterior e remove arquivo novo');
 console.log('ANEXOS_POSTGRES_REAL:',passed,'cenários aprovados');

}finally{try{if(created){await pool.query(`DROP SCHEMA ${q} CASCADE`);assert.equal((await pool.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0)}}finally{await pool.end();await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.access(root));console.log('ANEXOS_POSTGRES_LIMPEZA: SUCCESS')}}
