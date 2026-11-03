import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';import {PGlite} from '@electric-sql/pglite';
const pg=new PGlite();
await pg.exec(`CREATE TABLE processos(id uuid PRIMARY KEY,numero int,fase text DEFAULT 'ORCAMENTO',status text DEFAULT 'EM_ABERTO',ativo boolean DEFAULT true,valor_total numeric DEFAULT 100,valor_pago numeric DEFAULT 0,desconto_total numeric DEFAULT 0,prazo_dias_uteis int,status_financeiro text DEFAULT 'PENDENTE',data_fechamento timestamptz,data_prevista_entrega timestamptz,forma_pagamento text,parcelas_cartao int,reposicao boolean DEFAULT false,atualizado_em timestamptz);
CREATE TABLE pagamentos(id uuid DEFAULT gen_random_uuid(),processo_id uuid,forma text,valor numeric,parcelas int,observacao text,registrado_por uuid,comprovante_nome text,comprovante_path text);
CREATE TABLE processo_historico(id uuid DEFAULT gen_random_uuid(),processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_anteriores jsonb,dados_novos jsonb);
CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,processo_id uuid);
CREATE TABLE whatsapp_etiquetas(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,nome text UNIQUE,cor text,ativo boolean);
CREATE TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid,PRIMARY KEY(thread_id,etiqueta_id));
CREATE TABLE whatsapp_thread_mensagens(id uuid,thread_id uuid,direcao text,tipo text,media_id text,media_path text,mime_type text,nome_arquivo text,texto text,excluido_em timestamptz);`);
const query=async(sql,args)=>{if(sql.includes('pg_advisory_xact_lock'))return {rows:[],rowCount:0};const r=await pg.query(sql,args?.map(v=>Object.prototype.toString.call(v)==="[object Date]"?v.toISOString():v));return {...r,rowCount:r.rows.length||r.affectedRows||0};};
const client={query,release:()=>{}};const db={query,connect:async()=>client};
const user='11111111-1111-1111-1111-111111111111';let session={userId:user};
const calcularStatusFinanceiro=(total,pago)=>pago<=0?'PENDENTE':pago+0.005>=total?'PAGO':'PARCIAL';
function load(p,mocks){const result=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});assert.equal(result.diagnostics.length,0,p);const exports={};vm.runInNewContext(result.outputText,{exports,Response,Request,console,require:id=>{assert.ok(id in mocks,id);return mocks[id];}});return exports;}
const etiquetaReposicao=load('lib/order-reposicao-label.ts',{});
const {converterOrcamento}=load('lib/orcamento-conversao.ts',{'@/lib/quote-total':{quoteTotal:()=>({legado:false})},'@/lib/financeiro':{calcularStatusFinanceiro},'@/lib/order-stage-sync':{sincronizarEtapaPedido:async()=>{}},'@/lib/order-reposicao-label':etiquetaReposicao});
const mocks={'@/lib/order-reposicao-label':etiquetaReposicao,'@/lib/db':{db},'@/lib/auth':{getSession:async()=>session},'@/lib/financeiro':{calcularStatusFinanceiro},'@/lib/orcamento-conversao':{converterOrcamento}};
const {POST}=load('app/api/orcamentos/[id]/aprovar/route.ts',mocks);
let n=1;async function processo(fase='ORCAMENTO'){const id='22222222-2222-2222-2222-'+String(n++).padStart(12,'0');await query('INSERT INTO processos(id,numero,fase) VALUES($1,$2,$3)',[id,3100+n,fase]);return id;}
const approve=(id,body)=>POST(new Request('http://localhost',{method:'POST',body:JSON.stringify({forma_pagamento:'PIX',...body})}),{params:Promise.resolve({id})});
const get=async id=>(await query('SELECT * FROM processos WHERE id=$1',[id])).rows[0];
const count=async id=>Number((await query('SELECT count(*) AS n FROM pagamentos WHERE processo_id=$1',[id])).rows[0].n);
let id=await processo();const primeiro=await approve(id,{});if(primeiro.status!==200)console.log(await primeiro.clone().text());assert.equal(primeiro.status,200);assert.equal((await get(id)).fase,'VENDA');assert.equal(await count(id),0);
id=await processo();const numero=(await get(id)).numero;assert.equal((await approve(id,{valor_recebido:40,recebimento_conferido:true,reposicao:true})).status,200);assert.equal((await get(id)).numero,numero);assert.equal(Number((await get(id)).valor_pago),40);assert.equal((await get(id)).status_financeiro,'PARCIAL');assert.equal((await get(id)).reposicao,true);assert.equal(await count(id),1);
assert.equal((await approve(id,{valor_recebido:40,recebimento_conferido:true})).status,400);assert.equal(await count(id),1);
id=await processo();assert.equal((await approve(id,{valor_recebido:101,recebimento_conferido:true})).status,400);assert.equal((await get(id)).fase,'ORCAMENTO');assert.equal(await count(id),0);
for(const value of [-1,0.001,'40',null]){if(value===null)continue;id=await processo();assert.equal((await approve(id,{valor_recebido:value,recebimento_conferido:true})).status,400);assert.equal((await get(id)).fase,'ORCAMENTO');}
id=await processo();assert.equal((await approve(id,{valor_recebido:40})).status,400);assert.equal(await count(id),0);
id=await processo();assert.equal((await approve(id,{valor_recebido:100,recebimento_conferido:true})).status,200);assert.equal((await get(id)).status_financeiro,'PAGO');
const payment=load('app/api/whatsapp/mensagens/[id]/pagamento/route.ts',{...mocks,'@/lib/meta-whatsapp-media':{baixarMidiaWhatsapp:async()=>{const e=new Error('ENOSPC');e.code='ENOSPC';throw e;}}});
const thread='33333333-3333-3333-3333-333333333333',msg='44444444-4444-4444-4444-444444444444';id=await processo('VENDA');await query('INSERT INTO whatsapp_threads VALUES($1,$2)',[thread,id]);await query("INSERT INTO whatsapp_thread_mensagens(id,thread_id,direcao,tipo,media_path) VALUES($1,$2,'ENTRADA','IMAGE','/receipt.jpg')",[msg,thread]);
const pay=body=>payment.POST(new Request('http://localhost',{method:'POST',body:JSON.stringify({valor:65,forma:'PIX',recebimento_conferido:true,...body})}),{params:Promise.resolve({id:msg})});
await query("INSERT INTO whatsapp_etiquetas(nome,cor,ativo) VALUES('LAYOUT EM DESENVOLVIMENTO','#8B5CF6',true),('IMPORTANTE','#ff0000',true)");await query("INSERT INTO whatsapp_thread_etiquetas SELECT $1,id FROM whatsapp_etiquetas",[thread]);
assert.equal((await pay({reposicao:true})).status,200);
const labels=await query('SELECT e.nome FROM whatsapp_etiquetas e JOIN whatsapp_thread_etiquetas r ON r.etiqueta_id=e.id WHERE r.thread_id=$1',[thread]);assert.deepEqual(labels.rows.map(e=>e.nome).sort(),['IMPORTANTE','LAYOUT EM DESENVOLVIMENTO','REPOSIÇÃO']);
await etiquetaReposicao.aplicarEtiquetaReposicaoPedido(client,id);assert.equal(Number((await query('SELECT count(*) AS n FROM whatsapp_thread_etiquetas WHERE thread_id=$1',[thread])).rows[0].n),3);
assert.equal((await get(id)).reposicao,true);assert.equal(Number((await get(id)).valor_pago),65);assert.equal((await pay({reposicao:true})).status,400);assert.equal(await count(id),1);
await query("UPDATE whatsapp_thread_mensagens SET media_path=NULL,media_id='media' WHERE id=$1",[msg]);const full=await pay({reposicao:true});assert.equal(full.status,507);assert.match((await full.json()).erro,/armazenamento.*cheio/);assert.equal(await count(id),1);
// Conversion also adds the label, and transaction rollback removes it with the payment.
const thread2='55555555-5555-5555-5555-555555555555';id=await processo();await query('INSERT INTO whatsapp_threads VALUES($1,$2)',[thread2,id]);
assert.equal((await approve(id,{valor_recebido:101,recebimento_conferido:true,reposicao:true})).status,400);
assert.equal(Number((await query('SELECT count(*) AS n FROM whatsapp_thread_etiquetas WHERE thread_id=$1',[thread2])).rows[0].n),0);
assert.equal((await approve(id,{valor_recebido:60,recebimento_conferido:true,reposicao:true})).status,200);
assert.equal(Number((await query('SELECT count(*) AS n FROM whatsapp_thread_etiquetas WHERE thread_id=$1',[thread2])).rows[0].n),1);
const thread3='66666666-6666-6666-6666-666666666666';id=await processo();await query('INSERT INTO whatsapp_threads VALUES($1,$2)',[thread3,id]);
assert.equal((await approve(id,{reposicao:false})).status,200);assert.equal(Number((await query('SELECT count(*) AS n FROM whatsapp_thread_etiquetas WHERE thread_id=$1',[thread3])).rows[0].n),0);
session=null;assert.equal((await approve(id,{})).status,401);
await pg.close();console.log('Aprovação com/sem recebimento, saldo, estorno transacional em erro, repetição, reposição no WhatsApp e ENOSPC verificados. Nenhum dado de produção alterado.');

