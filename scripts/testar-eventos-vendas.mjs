import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';import {PGlite} from '@electric-sql/pglite';
const pg=new PGlite();
await pg.exec(`CREATE TABLE clientes(id uuid PRIMARY KEY,nome text,ativo boolean DEFAULT true);
CREATE TABLE processos(id uuid PRIMARY KEY,numero int,fase text DEFAULT 'VENDA',status text DEFAULT 'LAYOUT_APROVACAO',ativo boolean DEFAULT true,cliente_id uuid,equipe_empresa text,data_fechamento timestamptz DEFAULT '2026-10-28T15:00Z',data_prevista_entrega date,valor_total numeric DEFAULT 100,valor_pago numeric DEFAULT 0,desconto_total numeric DEFAULT 0,prazo_dias_uteis int DEFAULT 8,forma_pagamento text,parcelas_cartao int,reposicao boolean DEFAULT false,status_financeiro text,atualizado_em timestamptz);
CREATE TABLE eventos_calendario(id uuid DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean DEFAULT false,ativo boolean DEFAULT true,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
CREATE TABLE processo_historico(processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_anteriores jsonb,dados_novos jsonb,criado_em timestamptz DEFAULT now());
CREATE TABLE pagamentos(processo_id uuid,valor numeric);`);
const query=async(sql,args)=>{const r=await pg.query(sql,args?.map(v=>Object.prototype.toString.call(v)==='[object Date]'?v.toISOString():v));return {...r,rowCount:r.rows.length||r.affectedRows||0};};
const client={query,release(){}};const db={query,connect:async()=>client};
function load(p,mocks={}){const r=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});assert.equal(r.diagnostics.length,0,p);const exports={};vm.runInNewContext(r.outputText,{exports,Response,Request,URL,console,require:id=>{assert.ok(id in mocks,id);return mocks[id];}});return exports;}
const prazo=load('lib/prazo.ts'),date=load('lib/calendar-delivery-date.ts');
const finance=load('lib/financeiro.ts'),processo=load('lib/processo.ts',{'@/lib/financeiro':finance});
const stages=load('lib/order-stage-names.ts');
const production=load('lib/production-start.ts',{'@/lib/prazo':prazo,'@/lib/financeiro':finance,'@/lib/calendar-delivery-date':date});
const sync=load('lib/order-stage-sync.ts',{'@/lib/order-stage-names':stages,'@/lib/processo':processo,'@/lib/production-start':production,'@/lib/prazo':prazo,'@/lib/calendar-delivery-date':date});
const repair=load('lib/calendar-order-repair.ts',{'@/lib/order-stage-sync':sync,'@/lib/calendar-delivery-date':date});
const conversion=load('lib/orcamento-conversao.ts',{'@/lib/quote-total':{quoteTotal:()=>({legado:false})},'@/lib/financeiro':finance,'@/lib/order-stage-sync':sync,'@/lib/order-reposicao-label':load('lib/order-reposicao-label.ts')});
const user='11111111-1111-1111-1111-111111111111';let n=0;async function order(status='LAYOUT_APROVACAO'){const id='22222222-2222-2222-2222-'+String(++n).padStart(12,'0');await query('INSERT INTO processos(id,numero,status) VALUES($1,$2,$3)',[id,n,status]);return id;}
const events=async id=>(await query('SELECT * FROM eventos_calendario WHERE processo_id=$1',[id])).rows;
const missing=await order(),edited=await order(),deleted=await order(),done=await order(),delivered=await order('ENTREGUE'),cancelled=await order('CANCELADA'),ready=await order('MATERIAL_EM_LOJA'),material=await order('PRENSA');
for(const [id,active,complete] of [[edited,true,false],[deleted,false,false],[done,true,true]])await query("INSERT INTO eventos_calendario(titulo,processo_id,origem,data_inicio,ativo,concluido) VALUES('Preservar',$1,'ENTREGA_LAYOUT_ETIQUETA','2026-12-10T14:00Z',$2,$3)",[id,active,complete]);
await query("UPDATE processos SET data_prevista_entrega='2026-11-03' WHERE id=$1",[material]);
await query("INSERT INTO eventos_calendario(titulo,processo_id,origem,data_inicio) VALUES('Material',$1,'ENTREGA_AUTOMATICA','2026-11-03T00:00Z')",[material]);
const before=await events(edited);await query('BEGIN');const result=await repair.repararEventosPedidos(client,user);await query('COMMIT');assert.deepEqual(Array.from(result.criados),[1]);
assert.equal((await events(missing)).length,1);assert.equal((await events(missing))[0].data_inicio.toISOString(),sync.prazoLayout(new Date('2026-10-28T15:00Z')));
assert.deepEqual(await events(edited),before);for(const id of [deleted,done])assert.equal((await events(id)).length,1);for(const id of [delivered,cancelled,ready])assert.equal((await events(id)).length,0);
assert.equal((await events(material))[0].data_inicio.toISOString(),'2026-11-03T15:00:00.000Z');
assert.equal((await repair.repararEventosPedidos(client,user)).criados.length,0);
const approved=await order('EM_ABERTO');await query("UPDATE processos SET fase='ORCAMENTO' WHERE id=$1",[approved]);await query('BEGIN');await conversion.converterOrcamento(client,approved,user,'PIX',1,false);await query('COMMIT');assert.equal((await events(approved)).length,1);assert.equal((await query('SELECT fase FROM processos WHERE id=$1',[approved])).rows[0].fase,'VENDA');
const rolled=await order('EM_ABERTO');await query("UPDATE processos SET fase='ORCAMENTO' WHERE id=$1",[rolled]);await query('BEGIN');await conversion.converterOrcamento(client,rolled,user,'PIX',1,false);await query('ROLLBACK');assert.equal((await events(rolled)).length,0);assert.equal((await query('SELECT fase FROM processos WHERE id=$1',[rolled])).rows[0].fase,'ORCAMENTO');
const newMaterial=await order('PRENSA');await query("UPDATE processos SET data_prevista_entrega='2026-11-04' WHERE id=$1",[newMaterial]);await sync.sincronizarEtapaPedido(client,newMaterial);assert.equal((await events(newMaterial))[0].data_inicio.toISOString(),'2026-11-04T15:00:00.000Z');
await query("UPDATE processos SET status='ENTREGUE' WHERE id=$1",[newMaterial]);await sync.sincronizarEtapaPedido(client,newMaterial);assert.equal((await events(newMaterial))[0].ativo,false);
let session={userId:user};const mocks={'@/lib/db':{db},'@/lib/auth':{getSession:async()=>session}};
const api=load('app/api/calendario/route.ts',mocks);const response=await api.GET(new Request('http://local/api/calendario?inicio=2026-11-01T03:00Z&fim=2026-12-01T03:00Z'));assert.equal(response.status,200);const data=await response.json();assert.ok(data.atrasados.some(e=>e.processo_id===missing));assert.ok(!data.eventos.some(e=>e.processo_id===missing));
const route=load('app/api/calendario/sincronizar/route.ts',{...mocks,'@/lib/calendar-order-repair':repair});session=null;assert.equal((await route.POST()).status,401);
load('app/calendario/page.tsx',{'react/jsx-runtime':{},react:{},'@/components/ui/AppShell':{},'@/lib/calendar-month':load('lib/calendar-month.ts')});
await pg.close();console.log('OK: aprovação + evento atômicos, rollback, reparação histórica idempotente, exclusões e ajustes preservados, etapas finais, data Bahia e pendências fora do mês.');

