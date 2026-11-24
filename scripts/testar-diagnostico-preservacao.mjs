import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import path from 'node:path';
import ts from 'typescript';

const local=process.env.PRESERVATION_TEST_ENGINE==='pglite';
let pg,close;
if(local){const {PGlite}=await import('@electric-sql/pglite');pg=new PGlite();close=()=>pg.close();}
else{
 assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.PGDATABASE,'homologacao_ci');
 assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
 const {default:driver}=await import('pg'),pool=new driver.Pool();pg=await pool.connect();
 const schema='ci_preservation_'+randomUUID().replaceAll('-','');
 await pg.query('CREATE SCHEMA "'+schema+'"');await pg.query('SET search_path TO "'+schema+'",pg_catalog');
 close=async()=>{try{await pg.query('DROP SCHEMA "'+schema+'" CASCADE');}finally{pg.release();await pool.end();}};
}
const db={query:(...args)=>pg.query(...args)};
const unexpected=()=>{throw Error('Diagnostic must never download or rewrite attachments');};
const mods={
 '@/lib/db':{db},'@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:async()=>{}},
 '@/lib/private-file-storage':{ensureStorageSchema:async()=>{},storageConfigured:()=>true,readStoredFile:unexpected,writeStoredFile:unexpected},
 '@/lib/meta-whatsapp-media':{obterConteudoMidiaWhatsapp:unexpected},
 'node:crypto':{},'node:path':path,'node:fs/promises':{statfs:async()=>{throw Error('No disk probe in fixture');}},
};
const exports={};
vm.runInNewContext(ts.transpileModule(readFileSync('lib/whatsapp-preservation.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,
 {exports,process:{env:{}},require:n=>{assert.ok(n in mods,n);return mods[n];}});
try{
 const sql=`CREATE TABLE whatsapp_threads(id int PRIMARY KEY,ativo boolean);
 CREATE TABLE whatsapp_thread_mensagens(id int PRIMARY KEY,thread_id int,tipo text,media_path text,media_id text,raw_json jsonb,excluido_em timestamptz,criado_em timestamptz DEFAULT now());
 CREATE TABLE whatsapp_media_preservation(message_id int,estado text,erro text,proxima_tentativa timestamptz,verificado_em timestamptz);
 CREATE TABLE whatsapp_message_versions(id int);
 INSERT INTO whatsapp_threads VALUES(1,true),(2,false);
 INSERT INTO whatsapp_thread_mensagens(id,thread_id,tipo,media_path,media_id,raw_json) VALUES
 (1,1,'IMAGE','/copy.png',NULL,NULL),(2,1,'IMAGE','/local.png',NULL,NULL),
 (3,1,'IMAGE',NULL,NULL,NULL),(4,1,'IMAGE',NULL,'','{"image":{"id":"original-id"}}'),
 (5,1,'DOCUMENT',NULL,NULL,'{"pdf_base64":"original"}'),(6,1,'VIDEO',NULL,'remote',NULL),
 (7,2,'IMAGE',NULL,NULL,NULL),(8,1,'TEXT',NULL,NULL,NULL),(9,1,'IMAGE',NULL,NULL,NULL);
 UPDATE whatsapp_thread_mensagens SET excluido_em=now() WHERE id=9;
 INSERT INTO whatsapp_media_preservation VALUES
 (1,'SALVO',NULL,now()-interval '1 hour',now()),(2,'LOCAL',NULL,now()-interval '1 hour',now()),
 (3,'FALHA','[ACESSO_META] Nova tentativa agendada.',now()-interval '1 hour',NULL),(4,'FALHA','sensitive-provider-url',now()+interval '1 day',NULL),
 (5,'PENDENTE',NULL,now()+interval '1 day',NULL);`;
 if(local)await pg.exec(sql);else await pg.query(sql);
 const before=(await db.query('SELECT count(*)::int AS n FROM whatsapp_thread_mensagens')).rows[0].n;
 const d=await exports.diagnosticoPreservacaoWhatsapp();
 assert.equal(d.midias.total,6);assert.equal(d.midias.salvos,1);assert.equal(d.midias.locais,1);
 assert.equal(d.midias.falhas,2);assert.equal(d.midias.pendentes,2);
 assert.equal(d.midias.verificacoes_disponiveis,2);assert.equal(d.midias.falhas_sem_origem_vinculada,1);
 assert.equal(d.falhas_por_causa.find(x=>x.codigo==='ACESSO_META').quantidade,1);
 assert.equal(d.falhas_por_causa.find(x=>x.codigo==='NAO_CLASSIFICADA').quantidade,1);
 assert.ok(!JSON.stringify(d).includes('sensitive-provider-url'));
 assert.ok(d.midias.proxima_tentativa);assert.equal(d.armazenamentoRemoto,true);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM whatsapp_thread_mensagens')).rows[0].n,before);
 console.log('PRESERVACAO_DIAGNOSTICO: contagens, agenda, origem e exclusões conferidas; nenhum arquivo ou mensagem alterado.');
}finally{await close();}
