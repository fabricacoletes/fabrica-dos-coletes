import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';
let engine,client,schema;const embedded=process.env.AUDIT_TEST_ENGINE==='pglite';
if(embedded){const {PGlite}=await import('@electric-sql/pglite');engine=new PGlite();client={query:(s,a)=>engine.query(s,a),exec:s=>engine.exec(s)};}
else{assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.PGDATABASE,'homologacao_ci');assert.ok(['localhost','127.0.0.1'].includes(process.env.PGHOST));const {Client}=await import('pg');engine=new Client();await engine.connect();schema='fluxo_teste_'+Date.now();await engine.query('CREATE SCHEMA '+schema);await engine.query('SET search_path TO '+schema);client={query:(s,a)=>engine.query(s,a),exec:s=>engine.query(s)};}
const cache={};function load(p,m={}){if(cache[p])return cache[p];const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(id in m)return m[id];throw Error(id)},structuredClone,Response,Set,Map,Date,console});return cache[p]=exports;}
try{
 await client.exec(`CREATE TABLE whatsapp_fluxos(id integer PRIMARY KEY,rascunho jsonb,publicado jsonb,publicado_em timestamptz,atualizado_em timestamptz);
 CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,dados_coletados jsonb,modo_atendimento text,aguardando_humano boolean,status_atendimento text,motivo_humano text,erro_ia text);
 CREATE TABLE whatsapp_fluxo_estados_experimentais(thread_id uuid PRIMARY KEY,bloco_atual text,aguardando_cliente boolean,versao_publicada_em timestamptz,atualizado_em timestamptz);
 CREATE TABLE whatsapp_etiquetas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome text UNIQUE,cor text,ativo boolean);
 CREATE TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid,UNIQUE(thread_id,etiqueta_id));`);
 const original=JSON.parse(fs.readFileSync('scripts/fixtures/fluxo-conversacional-legado.json','utf8'));
 await client.query("INSERT INTO whatsapp_fluxos VALUES(1,$1,$1,'2026-10-27T01:00:00Z','2026-10-27T01:00:00Z')",[JSON.stringify(original)]);
 const ids=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004'];
 const stages=['pos-catalogo','enviar-orcamento-pronto','registrar-pagamento-confirmado','bloco-inexistente-antigo'];
 for(let i=0;i<ids.length;i++){await client.query("INSERT INTO whatsapp_threads VALUES($1,'{\"nome_cliente\":\"Teste Preservado\"}','IA',false,'EM_ANDAMENTO',null,null)",[ids[i]]);await client.query("INSERT INTO whatsapp_fluxo_estados_experimentais VALUES($1,$2,true,'2026-10-27T01:00:00Z',now())",[ids[i],stages[i]]);}
 const menu=load('lib/whatsapp-menu-choice.ts');const audit=load('lib/whatsapp-flow-audit.ts',{'@/lib/whatsapp-menu-choice':menu});let fail=false;
 const db={query:(s,a)=>client.query(s,a),connect:async()=>({query:async(s,a)=>{if(fail&&s.includes('INSERT INTO whatsapp_thread_etiquetas'))throw Error('Falha simulada');return client.query(s,a)},release(){}})};
 const route=load('app/api/whatsapp/fluxo/revisao-conversacional/route.ts',{'@/lib/auth':{getSession:async()=>({id:'fixture'})},'@/lib/db':{db},'@/lib/whatsapp-flow-audit':audit});
 const post=versao=>route.POST(new Request('https://fixture.test',{method:'POST',body:JSON.stringify({acao:'aplicar_publicar',versao})}));
 const preview=await (await route.GET()).json();assert.equal(preview.antes.blocos,101);assert.equal(preview.depois.problemas.length,0);
 let result=await post('2026-10-20T00:00:00Z');assert.equal(result.status,409);assert.equal((await client.query('SELECT rascunho FROM whatsapp_fluxos')).rows[0].rascunho.nodes.length,101);
 fail=true;result=await post(preview.versao);assert.equal(result.status,409);assert.equal((await client.query('SELECT rascunho FROM whatsapp_fluxos')).rows[0].rascunho.nodes.length,101);assert.equal(Number((await client.query("SELECT count(*) AS n FROM whatsapp_threads WHERE modo_atendimento='AGUARDANDO'")).rows[0].n),0);
 fail=false;result=await post(preview.versao);const applied=await result.json();assert.equal(result.status,200,JSON.stringify(applied));assert.equal(applied.depois,54);assert.equal(applied.encaminhadas,2);
 const flow=(await client.query('SELECT * FROM whatsapp_fluxos')).rows[0];assert.equal(flow.publicado.nodes.length,54);assert.equal(JSON.stringify(flow.rascunho),JSON.stringify(flow.publicado));
 const backup=(await client.query('SELECT original FROM whatsapp_fluxo_revisoes')).rows;assert.equal(backup.length,1);assert.equal(backup[0].original.rascunho.nodes.length,101);
 const threads=(await client.query('SELECT * FROM whatsapp_threads ORDER BY id')).rows;assert.equal(threads[0].modo_atendimento,'IA');assert.equal(threads[1].modo_atendimento,'IA');assert.equal(threads[1].dados_coletados.__pergunta_revisada.bloco,'enviar-orcamento-pronto');assert.equal(threads[2].modo_atendimento,'AGUARDANDO');assert.equal(threads[3].modo_atendimento,'AGUARDANDO');for(const t of threads)assert.equal(t.dados_coletados.nome_cliente,'Teste Preservado');
 result=await post(flow.atualizado_em);const again=await result.json();assert.equal(result.status,200);assert.equal(again.semAlteracoes,true);assert.equal(Number((await client.query('SELECT count(*) AS n FROM whatsapp_fluxo_revisoes')).rows[0].n),1);
 console.log(JSON.stringify({result:'SUCCESS',checks:22,engine:embedded?'PGlite':'PostgreSQL',realMessages:0,productionWrites:0}));
}finally{if(embedded)await engine.close();else{if(schema)await engine.query('DROP SCHEMA '+schema+' CASCADE');await engine.end();}}
