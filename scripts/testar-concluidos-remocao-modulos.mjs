import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes,createRequire} from 'node:module';
const require=createRequire(import.meta.url),root=process.env.CLEANUP_SOURCE_ROOT||'.';
function load(file,mocks,names){const js=stripTypeScriptTypes(fs.readFileSync(root+'/'+file,'utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>`const {${n}}=require(${JSON.stringify(p)});`).replace(/export\s+/g,'');const exports={};vm.runInNewContext(js+'\nObject.assign(exports,{'+names.join(',')+'});',{exports,require:p=>{assert.ok(p in mocks,'Unexpected dependency '+p);return mocks[p]},Response,URL,console});return exports;}
let checks=0;function ok(v,n){assert.ok(v,n);checks++;}
let pool,sqls=[];
const fixture=[{id:'a',status:'PRENSA'},{id:'b',status:'ENTREGUE'},{id:'c',status:null},{id:'d',status:'CANCELADA'},{id:'g',status:'MATERIAL_EM_LOJA'}];
let db={query:async(sql,args)=>{sqls.push(sql);return {rows:fixture.filter(p=>args[0]?['MATERIAL_EM_LOJA','ENTREGUE','CANCELADA'].includes(p.status):!['MATERIAL_EM_LOJA','ENTREGUE','CANCELADA'].includes(p.status))}}};
if(process.env.CLEANUP_TEST_DATABASE_URL){const u=new URL(process.env.CLEANUP_TEST_DATABASE_URL);assert.ok(['localhost','127.0.0.1'].includes(u.hostname)&&u.pathname==='/concluidos_ci');const {Pool}=require('pg');pool=new Pool({connectionString:u.href});db=pool;await db.query(`
 CREATE TABLE clientes(id text PRIMARY KEY,nome text,whatsapp text,cpf_cnpj text);
 CREATE TABLE vendedores(id text PRIMARY KEY,nome text);
 CREATE TABLE processos(id text PRIMARY KEY,numero int,data_criacao timestamptz,data_fechamento timestamptz,data_prevista_entrega timestamptz,data_aprovacao_layout timestamptz,status text,valor_total numeric,valor_pago numeric,status_financeiro text,forma_pagamento text,parcelas_cartao int,reposicao boolean,equipe_empresa text,vendedor_id text,liberacao_financeira_manual boolean,liberacao_financeira_motivo text,atualizado_em timestamptz,cliente_id text,fase text,ativo boolean);
 CREATE TABLE pagamentos(processo_id text,valor numeric);
 CREATE TABLE processo_historico(processo_id text,criado_em timestamptz,dados_novos jsonb,dados_anteriores jsonb);
 CREATE TABLE processo_itens(processo_id text,quantidade numeric);
 INSERT INTO processos(id,numero,status,fase,ativo) VALUES('a',1,'PRENSA','VENDA',true),('b',2,'ENTREGUE','VENDA',true),('c',3,NULL,'VENDA',true),('d',4,'CANCELADA','VENDA',true),('e',5,'ENTREGUE','ORCAMENTO',true),('f',6,'ENTREGUE','VENDA',false),('g',7,'MATERIAL_EM_LOJA','VENDA',true);
 `);}
try{
 const finance=load('lib/financeiro.ts',{},['podeEntrarProducao','calcularStatusFinanceiro']);
 const calendar=load('lib/calendar-delivery-date.ts',{},['horarioEntregaCalendario']);
 const api=load('app/api/vendas/route.ts',{'@/lib/financeiro':finance,'@/lib/order-stage-names':{normalizarStatusPedido:s=>s==='COSTURA'?'PRENSA':s},'@/lib/vendedor-comercial':{vendedorComercialSql:()=> 'true'},'@/lib/db':{db},'@/lib/ensure-process-lifecycle-schema':{ensureProcessLifecycleSchema:async()=>{}},'@/lib/ensure-commercial-names':{ensureCommercialNamesNormalized:async()=>{}}},['GET']);
 const read=async(q='')=>{const r=await api.GET(new Request('https://fixture.test/api/vendas'+q));return {status:r.status,...await r.json()};};
 let r=await read();ok(r.status===200&&r.vendas.length===2&&!r.vendas.some(p=>['ENTREGUE','MATERIAL_EM_LOJA','CANCELADA'].includes(p.status)),'Active sales excludes completed, collection and cancelled');
 r=await read('?situacao=concluidos');ok(r.status===200&&r.vendas.length===3&&['b','d','g'].every(id=>r.vendas.some(p=>p.id===id)),'Completed includes delivered, collection and cancelled');
 r=await read('?situacao=invalid');ok(r.status===400,'Invalid mode rejected');
 if(pool){await db.query("UPDATE processos SET status='ENTREGUE' WHERE id='a'");ok((await read()).vendas.length===1&&(await read('?situacao=concluidos')).vendas.length===4,'Changing status moves without duplication');await db.query("UPDATE processos SET status='PRENSA' WHERE id='a'");ok((await read()).vendas.length===2&&(await read('?situacao=concluidos')).vendas.length===3,'List follows current status');}
 let row={id:'p',numero:9,status:'LAYOUT_APROVACAO',valor_total:100,valor_pago:60,forma_pagamento:'PIX',reposicao:false,data_inicio_producao:null,prazo_dias_uteis:8},writes=[];
 const client={query:async(sql,args)=>{assert.ok(!/estoque|fornecedores/i.test(sql),'Removed module cannot be queried');if(sql.includes('FOR UPDATE OF p'))return {rowCount:1,rows:[row]};if(sql.includes('SUM(valor)'))return {rowCount:1,rows:[{total:row.valor_pago}]};if(sql.includes('SELECT data_inicio'))return {rowCount:0,rows:[]};if(sql.includes('SELECT id'))return {rowCount:0,rows:[]};writes.push(sql);return {rowCount:1,rows:[]};}};
 const prod=load('lib/production-start.ts',{'@/lib/calendar-delivery-date':calendar,'@/lib/financeiro':finance,'@/lib/prazo':{calcularDataPrevistaEntrega:()=>new Date('2026-10-30T12:00:00Z')}},['iniciarProducaoProcesso']);
 await prod.iniciarProducaoProcesso(client,'p');ok(writes.some(s=>s.includes("status='PRENSA'")),'Paid entry starts production without stock');ok(writes.some(s=>s.includes('eventos_calendario')),'Delivery schedule maintained');ok(writes.some(s=>s.includes('processo_historico')),'History maintained');
 row={...row,valor_pago:10};writes=[];await prod.iniciarProducaoProcesso(client,'p');ok(writes.some(s=>s.includes("status='PRENSA'")),'Partial PIX remains allowed');
 row={...row,forma_pagamento:'CARTAO'};writes=[];await assert.rejects(()=>prod.iniciarProducaoProcesso(client,'p'),/Pagamento insuficiente/);ok(writes.length===0,'Partial card payment remains blocked');
 row={...row,status:'PRENSA',data_inicio_producao:new Date(),valor_pago:60};writes=[];const repeated=await prod.iniciarProducaoProcesso(client,'p');ok(repeated.ja_iniciado===true&&writes.length===0,'Repeated start remains idempotent');
 const xmlsql=[];const xmlclient={query:async(sql)=>{xmlsql.push(sql);assert.ok(!/estoque|FROM fornecedores|JOIN fornecedores|UPDATE fornecedores/i.test(sql));if(sql.includes('SELECT * FROM compras_xml WHERE'))return {rowCount:1,rows:[{status:'AGUARDANDO_CONFERENCIA'}]};if(sql.includes('SELECT * FROM compras_xml_itens'))return {rowCount:1,rows:[{id:'i',produto_sugerido_id:'produto',descricao_fornecedor:'Documento fixture'}]};return {rowCount:1,rows:[]};},release(){}};
 const xml=load('app/api/fiscal/compras-xml/[id]/confirmar/route.ts',{'@/lib/db':{db:{connect:async()=>xmlclient}},'@/lib/auth':{getSession:async()=>({userId:'fixture'})},'@/lib/ensure-purchase-xml-schema':{ensurePurchaseXmlSchema:async()=>{}}},['POST']);
 r=await xml.POST(new Request('https://fixture.test',{method:'POST',headers:{'content-type':'application/json'},body:'{"itens":[]}'}),{params:Promise.resolve({id:'fixture'})});ok(r.status===200&&xmlsql.includes('COMMIT'),'Fiscal confirmation works without stock or supplier registry');
 for(const p of ['app/api/estoque/route.ts','app/api/estoque/movimentar/route.ts','app/fornecedores/page.tsx','app/api/fornecedores/route.ts','app/api/fornecedores/[id]/route.ts','lib/estoque.ts'])ok(!fs.existsSync(root+'/'+p),'Removed '+p);
 const ui=fs.readFileSync(root+'/components/VendasLista.tsx','utf8');ok(ui.includes('concluidos?"concluidos":"ativas"'),'Both pages use server filtering');
 console.log(JSON.stringify({passed:checks,database:pool?'isolated PostgreSQL':'mocks',productionWrites:0,messagesSent:0}));
}finally{if(pool)await pool.end();}

