import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {randomUUID} from 'node:crypto';
const engine=process.env.STAGE_TEST_ENGINE==='pglite'?'pglite':'postgres';
let pg;
if(engine==='pglite'){
 const {PGlite}=await import('@electric-sql/pglite');pg=new PGlite();
}else{
 assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.PGDATABASE,'homologacao_ci');
 assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
 const {default:driver}=await import('pg');const pool=new driver.Pool(),client=await pool.connect();
 const schema='ci_stage_'+randomUUID().replaceAll('-','');
 await client.query('CREATE SCHEMA "'+schema+'"');await client.query('SET search_path TO "'+schema+'",pg_catalog');
 pg={query:(...args)=>client.query(...args),exec:sql=>client.query(sql),close:async()=>{try{await client.query('DROP SCHEMA "'+schema+'" CASCADE');}finally{client.release();await pool.end()}}};
}
const user=randomUUID();let queries=[],notifications=0,failAudit=false;
const query=async(sql,args)=>{queries.push(sql);if(failAudit&&sql.includes('INSERT INTO processo_historico'))throw Error('Falha simulada de auditoria');const result=engine==='pglite'&&!args?await pg.exec(sql):await pg.query(sql,args);const r=Array.isArray(result)?result.at(-1):result;return {...r,rowCount:r.rowCount??(r.rows.length||r.affectedRows||0)}};
let queue=Promise.resolve();
const db={query,connect:async()=>{const previous=queue;let release;queue=new Promise(r=>release=r);await previous;return {query,release}}};
const mods={
 '@/lib/meta-whatsapp-http':{metaGraphFetch:async()=>{throw Error('Rede desativada no teste de etapas');}},
 'next/server':{after:()=>{throw Error('Unexpected background task in stage fixture');}},
 '@/lib/db':{db},'@/lib/auth':{getSession:async()=>({userId:user,nome:'Vendedor fictício'})},
 '@/lib/ensure-process-lifecycle-schema':{ensureProcessLifecycleSchema:async()=>{}},
 '@/lib/material-em-loja-notification':{notificarMaterialEmLoja:async()=>{notifications++;return{ok:true}}},
 '@/lib/vendedor-comercial':{vendedorComercialSql:()=> 'true'},
 '@/lib/commercial-name':{normalizarNomeCadastro:s=>s,nomeOuNull:s=>String(s||'').trim()||null},
 '@/lib/ensure-client-photo-schema':{ensureClientPhotoSchema:async()=>{}},
 '@/lib/ensure-commercial-names':{ensureCommercialNamesNormalized:async()=>{}},
 '@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:async()=>{}},
 '@/lib/whatsapp-ownership':{ensureWhatsappOwnershipSchema:async()=>{}},
 '@/lib/whatsapp-resume':{retomarConversaIA:async()=>({})},
 '@/lib/whatsapp-customer-flow':{garantirClienteWhatsapp:async()=>{}},
 '@/lib/whatsapp-flow-experimental-state':{reiniciarContextoIa:async()=>({})},
};
function load(file){const key='@/'+file.replace(/\.ts$/,'');if(key in mods)return mods[key];const exports={};mods[key]=exports;const r=ts.transpileModule(readFileSync(file,'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}});assert.equal((r.diagnostics||[]).filter(x=>x.category===ts.DiagnosticCategory.Error).length,0,file);vm.runInNewContext(r.outputText,{exports,Request,Response,URL,Date,Intl,console,require:n=>{if(n in mods)return mods[n];const file=n.replace('@/', '')+'.ts';if(realFiles.includes(file))return load(file);throw Error('Missing mock '+n)}});return exports;}
const realFiles=["lib/quote-status-sync.ts", "lib/whatsapp-order-links.ts", "lib/sale-item-total.ts", "lib/ensure-quote-discount-schema.ts", "lib/calendar-delivery-date.ts", "lib/payment-methods.ts", "lib/payment-date.ts", "lib/delivery-with-balance.ts", "lib/financeiro.ts", "lib/prazo.ts", "lib/processo.ts", "lib/production-start.ts", "lib/order-stage-names.ts", "lib/replacement-payment-calendar.ts", "lib/order-stage-deadline.ts", "lib/calendar-typing-event.ts", "lib/whatsapp-label-flow.ts", "lib/order-stage-sync.ts", "lib/correct-order-layout.ts", "lib/calendar-event-save.ts", "lib/quote-discount.ts", "lib/whatsapp-unread.ts", "lib/whatsapp-message-recovery.ts", "lib/whatsapp-unsupported.ts", "lib/whatsapp-read-receipt.ts", "lib/meta-whatsapp.ts", "lib/whatsapp-interactive-buttons.ts"];
for(const file of realFiles)mods['@/'+file.replace(/\.ts$/,'')]=load(file);
const sync=mods['@/lib/order-stage-sync'],names=mods['@/lib/order-stage-names'];
const statusAPI=load('app/api/processos/[id]/status/route.ts'),waAPI=load('app/api/whatsapp/conversas/[id]/route.ts'),saleAPI=load('app/api/vendas/[id]/route.ts'),salesAPI=load('app/api/vendas/route.ts'),calendar=load('app/api/calendario/route.ts');
try{
await pg.exec(`CREATE TABLE vendedores(id uuid PRIMARY KEY,nome text,ativo boolean DEFAULT true);
CREATE TABLE clientes(id uuid PRIMARY KEY,nome text,equipe_empresa text,whatsapp text,telefone text,email text,cpf_cnpj text,ativo boolean DEFAULT true,atualizado_em timestamptz DEFAULT now());
CREATE TABLE processos(id uuid PRIMARY KEY,numero bigint,data_criacao timestamptz DEFAULT now(),cliente_id uuid,vendedor_id uuid,fase text DEFAULT 'VENDA',ativo boolean DEFAULT true,status text,valor_total numeric(12,2),desconto_total numeric DEFAULT 0,valor_pago numeric(12,2),forma_pagamento text,status_financeiro text,parcelas_cartao int,reposicao boolean DEFAULT false,data_inicio_producao timestamptz,data_prevista_entrega date,data_aprovacao_layout timestamptz,layout_aprovado_por uuid,prazo_dias_uteis int DEFAULT 8,liberacao_financeira_manual boolean DEFAULT false,liberacao_financeira_motivo text,liberacao_financeira_por uuid,liberacao_financeira_em timestamptz,valor_entrada_acordado numeric,equipe_empresa text,observacoes text,data_fechamento timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
CREATE TABLE pagamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid,valor numeric,forma text,criado_em timestamptz DEFAULT now());
CREATE TABLE processo_historico(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_anteriores jsonb,dados_novos jsonb,criado_em timestamptz DEFAULT now());
CREATE TABLE processo_itens(id uuid PRIMARY KEY,processo_id uuid,quantidade numeric);
CREATE TABLE eventos_calendario(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean DEFAULT false,ativo boolean DEFAULT true,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,ativo boolean DEFAULT true,processo_id uuid,nome text,cliente_id uuid,modo_atendimento text DEFAULT 'IA',status_atendimento text,aguardando_humano boolean DEFAULT false,motivo_humano text,erro_ia text,nao_lidas int DEFAULT 0,etapa_etiqueta_manual boolean DEFAULT false,atualizado_em timestamptz DEFAULT now());
CREATE TABLE whatsapp_etiquetas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome text UNIQUE,cor text,ativo boolean DEFAULT true);
CREATE TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid,PRIMARY KEY(thread_id,etiqueta_id));`);
const order=randomUUID(),client=randomUUID(),thread=randomUUID(),thread2=randomUUID();
await query('INSERT INTO vendedores(id,nome) VALUES($1,$2)',[user,'Vendedor fictício']);
await query('INSERT INTO clientes(id,nome) VALUES($1,$2)',[client,'Cliente fictício']);
await query("INSERT INTO processos(id,numero,cliente_id,vendedor_id,status,valor_total,valor_pago,forma_pagamento,equipe_empresa) VALUES($1,900001,$2,$3,'LAYOUT_APROVACAO',100,60,'PIX','Equipe fictícia')",[order,client,user]);
await query("INSERT INTO pagamentos(processo_id,valor,forma) VALUES($1,60,'PIX')",[order]);
await query('INSERT INTO whatsapp_threads(id,processo_id,cliente_id) VALUES($1,$2,$3),($4,$2,$3)',[thread,order,client,thread2]);
await query("UPDATE whatsapp_threads SET modo_atendimento='AGUARDANDO',aguardando_humano=true WHERE id=$1",[thread2]);
const tags={};for(const n of [...names.ETAPAS_PEDIDO.map(e=>e.etiqueta),'IMPORTANTE','REPOSIÇÃO','TESTE NO TECIDO'])tags[n]=(await query('INSERT INTO whatsapp_etiquetas(nome) VALUES($1) RETURNING id',[n])).rows[0].id;
const labels=async(t=thread)=>(await query('SELECT e.nome FROM whatsapp_thread_etiquetas w JOIN whatsapp_etiquetas e ON e.id=w.etiqueta_id WHERE w.thread_id=$1',[t])).rows.map(x=>x.nome).sort();
const orderRow=async()=> (await query('SELECT * FROM processos WHERE id=$1',[order])).rows[0];
const events=async()=> (await query('SELECT * FROM eventos_calendario WHERE processo_id=$1',[order])).rows;
const wa=async(ns,t=thread)=>{const r=await waAPI.PUT(new Request('https://test.invalid/',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({etiqueta_ids:ns.map(n=>tags[n])})}),{params:Promise.resolve({id:t})});return{status:r.status,data:await r.json()}};
const status=async(s,id=order)=>{const r=await statusAPI.POST(new Request('https://test.invalid/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:s})}),{params:Promise.resolve({id})});return{status:r.status,data:await r.json()}};
let count=0;const ok=n=>{count++;console.log('OK '+n)};
assert.equal(names.ETAPAS_PEDIDO.map(e=>e.status).join(','),'DIGITACAO,LAYOUT_APROVACAO,PRENSA,MATERIAL_EM_LOJA,ENTREGUE,CANCELADA');assert.equal(names.normalizarStatusPedido('COSTURA'),'PRENSA');ok('seis etapas públicas, Costura preservada só como compatibilidade');
assert.equal(sync.prazoLayout(new Date('2026-10-27T15:00:00Z')),'2026-10-29T15:00:00.000Z');
assert.equal(sync.prazoLayout(new Date('2026-10-16T15:00:00Z')),'2026-10-20T15:00:00.000Z');ok('prazo de layout de dois dias úteis preserva horário e ignora fim de semana');
let r=await wa(['IMPORTANTE','REPOSIÇÃO','LAYOUT EM DESENVOLVIMENTO']);assert.equal(r.status,200,JSON.stringify(r));
assert.equal((await events()).filter(e=>e.ativo).length,1);assert.match((await events())[0].titulo,/ENTREGA DE LAYOUT.*Equipe fictícia #900001/);
assert.equal((await orderRow()).status,'LAYOUT_APROVACAO');ok('etiqueta de layout sincroniza venda e cria evento');
assert.equal((await wa(['IMPORTANTE','REPOSIÇÃO','LAYOUT EM DESENVOLVIMENTO'])).status,200);assert.equal((await events()).length,1);ok('repetição não duplica nem reagenda layout');
r=await wa(['IMPORTANTE','REPOSIÇÃO','DIGITAÇÃO']);assert.equal(r.status,200,JSON.stringify(r));
assert.equal((await orderRow()).status,'DIGITACAO');
assert.equal((await events()).filter(e=>e.ativo&&e.origem==='DIGITACAO_PEDIDO').length,1);ok('layout para digitação cria entrega na agenda');
await query("UPDATE processos SET data_prevista_entrega='2026-11-30' WHERE id=$1",[order]);
await query("UPDATE eventos_calendario SET data_inicio='2026-11-13T15:00:00Z' WHERE processo_id=$1 AND origem='DIGITACAO_PEDIDO' AND ativo=true",[order]);
r=await wa(['IMPORTANTE','REPOSIÇÃO','DIGITAÇÃO','EM PRODUÇÃO']);assert.equal(r.status,200,JSON.stringify(r));
assert.equal((await orderRow()).status,'PRENSA');assert.ok((await orderRow()).data_aprovacao_layout);
assert.equal(new Date((await orderRow()).data_prevista_entrega).toISOString().slice(0,10),'2026-11-13');
assert.equal(new Date((await events()).find(e=>e.ativo&&e.origem==='ENTREGA_AUTOMATICA').data_inicio).toISOString(),'2026-11-13T15:00:00.000Z');ok('digitação para produção mantém exatamente o horário e dia visíveis mesmo com previsão divergente');
assert.deepEqual(await labels(),['EM PRODUÇÃO','IMPORTANTE','REPOSIÇÃO'].sort());assert.deepEqual(await labels(thread2),['EM PRODUÇÃO']);
assert.equal((await query('SELECT modo_atendimento FROM whatsapp_threads WHERE id=$1',[thread2])).rows[0].modo_atendimento,'AGUARDANDO');
assert.equal((await events()).filter(e=>e.ativo&&e.origem==='ENTREGA_LAYOUT_ETIQUETA').length,0);
assert.equal((await events()).filter(e=>e.ativo&&e.origem==='ENTREGA_AUTOMATICA').length,1);ok('produção sincroniza todas as conversas, preserva auxiliares/IA e substitui evento de layout');
const start=(await orderRow()).data_inicio_producao;
r=await wa(['IMPORTANTE','REPOSIÇÃO','EM PRODUÇÃO','TESTE NO TECIDO']);assert.equal(r.status,200);assert.equal(new Date((await orderRow()).data_inicio_producao).getTime(),new Date(start).getTime());ok('etiqueta auxiliar não reinicia produção');
r=await status('MATERIAL_EM_LOJA');assert.equal(r.status,200,JSON.stringify(r));assert.ok((await labels()).includes('NA LOJA PARA RETIRADA'));assert.equal((await events()).filter(e=>e.ativo).length,0);assert.equal(notifications,1);ok('Vendas muda etiqueta para retirada, limpa evento e solicita aviso uma vez');
r=await status('ENTREGUE');assert.equal(r.status,400);assert.equal((await orderRow()).status,'MATERIAL_EM_LOJA');assert.ok((await labels()).includes('NA LOJA PARA RETIRADA'));ok('entrega sem quitação rejeita transação inteira');
await query('UPDATE pagamentos SET valor=100 WHERE processo_id=$1',[order]);await query('UPDATE processos SET valor_pago=100 WHERE id=$1',[order]);
await query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,processo_id,origem) VALUES('Manual vinculado','MANUAL',now(),$1,'MANUAL'),('Layout antigo','ENTREGA',now(),$1,'ENTREGA_LAYOUT_ETIQUETA')",[order]);
const patch=await saleAPI.PATCH(new Request('https://test.invalid/',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:'ENTREGUE'})}),{params:Promise.resolve({id:order})});assert.equal(patch.status,200,JSON.stringify(await patch.json()));
assert.equal((await events()).filter(e=>e.ativo).length,0);assert.ok((await labels()).includes('MATERIAL ENTREGUE'));ok('edição do pedido concluído limpa todos os eventos vinculados e sincroniza etiquetas');
await query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,processo_id,origem) VALUES('Evento antigo entregue','ENTREGA',now(),$1,'ENTREGA_LAYOUT_ETIQUETA')",[order]);
await query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,origem) VALUES('Agenda independente','MANUAL',now(),'MANUAL')");
queries=[];const cal=await (await calendar.GET(new Request('https://test.invalid/'))).json();assert.ok(!cal.eventos.some(e=>e.processo_id===order));assert.ok(cal.eventos.some(e=>e.titulo==='Agenda independente'));assert.ok(!queries.some(s=>/UPDATE|INSERT|DELETE/.test(s)));ok('calendário oculta eventos antigos entregues sem gravar em consulta nem afetar outros compromissos');
assert.equal((await status('ENTREGUE')).status,200);assert.equal((await events()).filter(e=>e.ativo).length,0);ok('reaplicar Material Entregue também limpa eventos antigos');
const legacy=randomUUID();await query("INSERT INTO processos(id,numero,cliente_id,status,valor_total,valor_pago,forma_pagamento,data_inicio_producao) VALUES($1,900002,$2,'COSTURA',100,100,'PIX',now())",[legacy,client]);
await query("INSERT INTO pagamentos(processo_id,valor,forma) VALUES($1,100,'PIX')",[legacy]);
const list=await (await salesAPI.GET(new Request('https://test.invalid/?situacao=ativas'))).json();assert.equal(list.vendas.find(v=>v.id===legacy).status,'PRENSA');assert.equal((await status('MATERIAL_EM_LOJA',legacy)).status,200);ok('pedido antigo em Costura é exibido como produção e avança direto para retirada');
const pending=randomUUID(),pendingThread=randomUUID();await query("INSERT INTO processos(id,numero,cliente_id,status,valor_total,valor_pago,forma_pagamento) VALUES($1,900003,$2,'LAYOUT_APROVACAO',100,0,'CARTAO')",[pending,client]);await query('INSERT INTO whatsapp_threads(id,processo_id,cliente_id) VALUES($1,$2,$3)',[pendingThread,pending,client]);
assert.equal((await wa(['EM PRODUÇÃO'],pendingThread)).status,400);assert.deepEqual(await labels(pendingThread),[]);ok('etiqueta não contorna validação financeira nem deixa etiquetas parciais');
assert.equal((await wa(['LAYOUT EM DESENVOLVIMENTO','EM PRODUÇÃO'],pendingThread)).status,400);assert.deepEqual(await labels(pendingThread),[]);ok('seleção ambígua de duas etapas é rejeitada');
failAudit=true;assert.equal((await status('CANCELADA',pending)).status,400);failAudit=false;assert.equal((await query('SELECT status FROM processos WHERE id=$1',[pending])).rows[0].status,'LAYOUT_APROVACAO');ok('falha de auditoria desfaz mudança de etapa');
const seller=readFileSync('app/vendedores/page.tsx','utf8');assert.match(seller,/autoComplete="new-password"/);assert.match(seller,/cadastro-vendedor-email/);assert.match(seller,/setForm\(\{\.\.\.vazio\}\)/);assert.match(seller,/readOnly=\{modal==="novo"/);ok('novo vendedor usa formulário limpo e campos sem preenchimento de login');
console.log(`ETAPAS: ${count} cenários aprovados (${engine}), sem dados reais ou mensagens enviadas.`);
}finally{await pg.close();}
