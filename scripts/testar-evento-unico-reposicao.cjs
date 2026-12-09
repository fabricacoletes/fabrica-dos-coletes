const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
function load(path,mocks={}){const result=ts.transpileModule(fs.readFileSync(path,'utf8'),{fileName:path,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(result.diagnostics.length,0);const exports={};vm.runInNewContext(result.outputText,{exports,require:name=>{assert.ok(name in mocks,name);return mocks[name]},Date,Intl,console});return exports;}
(async()=>{
 let pg;
 if(process.env.REPLACEMENT_TEST_PGLITE==='1'){
  const {PGlite}=require('@electric-sql/pglite');pg=new PGlite();
 }else{
  assert.equal(process.env.PGDATABASE,'homologacao_ci','Use somente o banco isolado do CI.');
  const {Client}=require('pg');const c=new Client();await c.connect();
  await c.query('BEGIN');await c.query('CREATE SCHEMA replacement_calendar_test');
  await c.query('SET LOCAL search_path TO replacement_calendar_test');
  pg={query:(...args)=>c.query(...args),exec:sql=>c.query(sql),close:async()=>{await c.query('ROLLBACK');await c.end();}};
 }
 const prazo=load('lib/prazo.ts'),horario=load('lib/calendar-delivery-date.ts');
 const repo=load('lib/replacement-payment-calendar.ts',{'@/lib/prazo':prazo,'@/lib/calendar-delivery-date':horario});
 let typingCalls=0,layoutCalls=0;
 const {repararEventosPedidos:repair}=load('lib/calendar-order-repair.ts',{
  '@/lib/replacement-payment-calendar':repo,
  '@/lib/calendar-typing-event':{sincronizarEventoDigitacao:async()=>{typingCalls++;throw Error('Reposição existente não deve criar outro evento');}},
  '@/lib/order-stage-sync':{prazoLayout:()=>{layoutCalls++;throw Error('Reposição existente não deve recalcular prazo de layout');}},
  '@/lib/calendar-delivery-date':horario
 });
 await pg.exec(`CREATE TABLE clientes(id text PRIMARY KEY,nome text);
 CREATE TABLE processos(id text PRIMARY KEY,numero int,cliente_id text,equipe_empresa text,fase text,ativo boolean,reposicao boolean,status text,prazo_dias_uteis int,data_fechamento timestamptz,data_prevista_entrega date,atualizado_em timestamptz);
 CREATE TABLE pagamentos(processo_id text,valor numeric,criado_em timestamptz);
 CREATE TABLE eventos_calendario(id text PRIMARY KEY DEFAULT gen_random_uuid()::text,titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id text,processo_id text,origem text,concluido boolean DEFAULT false,ativo boolean DEFAULT true,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz);
 CREATE TABLE processo_historico(processo_id text,tipo_evento text,descricao text,usuario_id text,dados_novos jsonb,criado_em timestamptz DEFAULT now());
 INSERT INTO processos VALUES('p',3335,null,'Caio Futebol Clube','VENDA',true,true,'LAYOUT_APROVACAO',15,'2026-12-01T15:00Z','2026-12-23',now());
 INSERT INTO pagamentos VALUES('p',60,'2026-12-01T15:00Z');
 INSERT INTO eventos_calendario(id,processo_id,origem,data_inicio,titulo) VALUES
 ('delivery','p','ENTREGA_AUTOMATICA','2026-12-23T15:00Z','Entrega da reposição'),
 ('layout','p','ENTREGA_LAYOUT_ETIQUETA','2026-12-23T15:00Z','Entrega do layout'),
 ('manual','p','MANUAL','2026-12-23T18:00Z','Ligação combinada'),
 ('old','p','ENTREGA_LAYOUT_ETIQUETA','2026-12-02T15:00Z','Histórico');
 UPDATE eventos_calendario SET ativo=false WHERE id='old';`);
 const active=async()=> (await pg.query("SELECT id FROM eventos_calendario WHERE ativo AND origem<>'MANUAL' ORDER BY id")).rows.map(r=>r.id);
 await repo.sincronizarAgendaReposicao(pg,'p',{preservarPrevisao:true});
 assert.deepEqual(await active(),['delivery']);
 assert.equal((await pg.query("SELECT data_inicio::text AS data FROM eventos_calendario WHERE id='delivery'")).rows[0].data,'2026-12-23 15:00:00+00');
 assert.equal((await pg.query("SELECT count(*)::int AS n FROM eventos_calendario")).rows[0].n,4);
 assert.equal((await pg.query("SELECT ativo FROM eventos_calendario WHERE id='manual'")).rows[0].ativo,true);
 await repo.sincronizarAgendaReposicao(pg,'p',{preservarPrevisao:true});assert.deepEqual(await active(),['delivery']);
 await pg.exec("UPDATE eventos_calendario SET ativo=true WHERE id='layout';");
 let result=await repair(pg,'tester');assert.deepEqual(Array.from(result.consolidados),[3335]);assert.equal(result.criados.length,0);assert.deepEqual(await active(),['delivery']);
 const audit=(await pg.query("SELECT dados_novos FROM processo_historico WHERE tipo_evento='CALENDARIO_CONSOLIDADO'")).rows[0].dados_novos;
 assert.equal(audit.evento_mantido,'delivery');assert.deepEqual(audit.eventos_desativados,['layout']);
 result=await repair(pg,'tester');assert.equal(result.consolidados.length,0);assert.equal((await pg.query("SELECT count(*)::int AS n FROM processo_historico")).rows[0].n,1);
 await pg.exec("UPDATE eventos_calendario SET origem='ENTREGA_AJUSTADA',data_inicio='2026-12-24T17:00Z' WHERE id='delivery'; UPDATE processos SET data_prevista_entrega='2026-12-24'; UPDATE eventos_calendario SET ativo=true WHERE id='layout';");
 await repo.sincronizarAgendaReposicao(pg,'p',{preservarPrevisao:true});assert.deepEqual(await active(),['delivery']);
 assert.equal((await pg.query("SELECT data_inicio::text AS data FROM eventos_calendario WHERE id='delivery'")).rows[0].data,'2026-12-24 17:00:00+00');
 await pg.exec("UPDATE eventos_calendario SET ativo=true WHERE id='layout';");
 result=await repair(pg,'tester');assert.deepEqual(Array.from(result.consolidados),[3335]);assert.deepEqual(await active(),['delivery']);
 assert.equal(typingCalls,0);assert.equal(layoutCalls,0);
 // A conferência respeita exclusões anteriores e não recria uma entrega removida.
 await pg.exec("UPDATE eventos_calendario SET ativo=false WHERE origem<>'MANUAL';");
 result=await repair(pg,'tester');assert.equal(result.criados.length,0);assert.deepEqual(await active(),[]);
 // Pedido comum mantém o layout; não é tratado como reposição.
 await pg.exec("UPDATE processos SET reposicao=false; UPDATE eventos_calendario SET ativo=true WHERE id='layout';");
 await repo.sincronizarAgendaReposicao(pg,'p',{preservarPrevisao:true});result=await repair(pg,'tester');assert.deepEqual(await active(),['layout']);
 await pg.close();
 console.log('PASS: reposição com layout mantém uma entrega; prazo e evento ajustado preservados; sincronização idempotente e auditada; eventos manuais, histórico e exclusões preservados; pedido comum inalterado. Nenhum banco ou mensagem real.');
})().catch(e=>{console.error(e);process.exit(1)});
