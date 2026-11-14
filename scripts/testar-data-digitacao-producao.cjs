// Regression SQL sandbox: requires typescript and @electric-sql/pglite (available through NODE_PATH).
const fs=require('fs'),vm=require('vm'),ts=require('typescript'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const cache={};
function mod(path,stubs={}){if(cache[path])return cache[path];const out=ts.transpileModule(fs.readFileSync(path+'.ts','utf8'),{fileName:path+'.ts',compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});assert.equal(out.diagnostics.length,0);const exports={};vm.runInNewContext(out.outputText,{exports,require:n=>n in stubs?stubs[n]:mod(n.replace('@/',''),stubs),Date,Intl,console});cache[path]=exports;return exports;}
(async()=>{
const db=new PGlite();
await db.exec(`CREATE TABLE clientes(id uuid primary key,nome text,ativo boolean default true);
CREATE TABLE processos(id uuid primary key,numero int,status text,fase text default 'VENDA',ativo boolean default true,cliente_id uuid,equipe_empresa text,valor_total numeric default 100,valor_pago numeric default 100,forma_pagamento text default 'PIX',reposicao boolean default false,data_inicio_producao timestamptz,data_prevista_entrega date,data_aprovacao_layout timestamptz,layout_aprovado_por uuid,liberacao_financeira_manual boolean default false,prazo_dias_uteis int default 10,atualizado_em timestamptz default now(),data_fechamento timestamptz default now());
CREATE TABLE pagamentos(id uuid default gen_random_uuid(),processo_id uuid,valor numeric,criado_em timestamptz default now());
CREATE TABLE eventos_calendario(id uuid primary key default gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean default false,ativo boolean default true,criado_em timestamptz default now(),atualizado_em timestamptz default now());
CREATE TABLE processo_historico(processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_anteriores jsonb,dados_novos jsonb,criado_em timestamptz default now());`);
const client={query:async(q,p)=>{const r=await db.query(q,p);return {...r,rowCount:r.rows.length||r.affectedRows||0}},release(){}};
const stubs={'@/lib/financeiro':{podeEntrarProducao:()=>true},'@/lib/processo':{entrouEmProducao:(from,to)=>from==='DIGITACAO'&&to==='PRENSA',validarAvancoStatus(){}},'@/lib/delivery-with-balance':{conferirEntregaComSaldo(){}},'@/lib/correct-order-layout':{corrigirProducaoIndevida(){throw Error('unexpected correction')}},'@/lib/ensure-process-lifecycle-schema':{ensureProcessLifecycleSchema:async()=>{}},'@/lib/db':{db:{connect:async()=>client}}};
const {alterarEtapaPedido}=mod('lib/order-stage-sync',stubs);
const {salvarCompromisso}=mod('lib/calendar-event-save',stubs);
const id='00000000-0000-0000-0000-000000003085',user='00000000-0000-0000-0000-000000000001';
let passed=0;
for(const reposicao of [false,true])for(const stored of [null,'2026-11-30','2026-11-11'])for(const via of ['vendas','calendario']){
await db.exec('TRUNCATE processos,pagamentos,eventos_calendario,processo_historico');
await db.query("INSERT INTO processos(id,numero,status,reposicao,data_prevista_entrega) VALUES($1,3085,'DIGITACAO',$2,$3)",[id,reposicao,stored]);
await db.query('INSERT INTO pagamentos(processo_id,valor,criado_em) VALUES($1,100,$2)',[id,'2026-11-14T15:00Z']);
const e=await db.query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,processo_id,origem) VALUES('DIGITAÇÃO - Baba Fma #3085','ENTREGA',$1,$2,'DIGITACAO_PEDIDO') RETURNING id",['2026-11-11T15:31Z',id]);
await db.exec('BEGIN');
if(via==='vendas')await alterarEtapaPedido(client,id,'PRENSA',user);
else {await db.exec('ROLLBACK');await salvarCompromisso({titulo:'DIGITAÇÃO - Baba Fma #3085',tipo:'ENTREGA',data_inicio:'2026-11-11T15:31Z',processo_id:id,status:'PRENSA',status_anterior:'DIGITACAO'},user,e.rows[0].id);}
const p=(await db.query('SELECT status,data_prevista_entrega::text AS data FROM processos')).rows[0];
const events=(await db.query('SELECT data_inicio FROM eventos_calendario WHERE ativo=true')).rows;
assert.equal(p.status,'PRENSA');assert.equal(p.data,'2026-11-11');assert.equal(events.length,1);assert.equal(new Date(events[0].data_inicio).toISOString().slice(0,10),'2026-11-11');passed++;
if(via==='vendas')await db.exec('ROLLBACK');
}
console.log('PASS '+passed+' regression cases: normal/replacement, null/stale/current process dates, sales/calendar status changes. One active event remains on 11/11.');
await db.close();
})().catch(e=>{console.error(e);process.exit(1)});
