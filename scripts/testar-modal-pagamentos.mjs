import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import * as crypto from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
const receiptsDir=await fsPromises.mkdtemp('/tmp/erp-receipts-');process.env.UPLOAD_DIR=receiptsDir;
const engine=process.env.PAYMENTS_TEST_ENGINE==='pglite'?'pglite':'postgres';
let pg,pool,schema;
if(engine==='pglite'){
 const {PGlite}=await import('@electric-sql/pglite');pg=new PGlite();
}else{
 assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.PGDATABASE,'homologacao_ci');
 assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));
 assert.equal(Number(process.env.PGPORT),5432);
 const {default:driver}=await import('pg');pool=new driver.Pool({max:5});
 const client=await pool.connect();schema='ci_payment_edit_'+randomUUID().replaceAll('-','');
 await client.query('CREATE SCHEMA "'+schema+'"');await client.query('SET search_path TO "'+schema+'",pg_catalog');
 pg={query:(...args)=>client.query(...args),exec:(sql)=>client.query(sql),close:async()=>{try{await client.query('DROP SCHEMA "'+schema+'" CASCADE');}finally{client.release();await pool.end();}}};
}
let session={userId:randomUUID()};
let failAudit=false,loseCommitResponse=false,tail=Promise.resolve();
const wrapQuery=target=>async(sql,args)=>{
  if(failAudit&&sql.includes('INSERT INTO processo_historico'))throw Error('simulated audit failure');
  const r=await target.query(sql,args);
  if(loseCommitResponse&&sql==='COMMIT'){loseCommitResponse=false;throw Error('simulated lost commit response');}
  return {...r,rowCount:r.rowCount??(r.rows.length||r.affectedRows||0)};
};
const query=wrapQuery(pg);
const db={query,connect:async()=>{
  if(pool){const c=await pool.connect();await c.query('SET search_path TO "'+schema+'",pg_catalog');return {query:wrapQuery(c),release:()=>c.release()};}
  const prior=tail;let release;tail=new Promise(r=>release=r);await prior;
  return {query,release};
}};
function load(file,extras={}){
 const exports={};
 const result=ts.transpileModule(readFileSync(file,'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}});
 const errors=(result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);
 assert.equal(errors.length,0,ts.formatDiagnosticsWithColorAndContext(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>process.cwd(),getNewLine:()=> '\n'}));
 vm.runInNewContext(result.outputText,{exports,Response,Request,URL,FormData,File,Buffer,process,require:n=>{
  if(n==='crypto')return crypto;
  if(n==='fs/promises')return fsPromises;
  if(n==='path')return path;
  if(n==='@/lib/db')return {db};
  if(n==='@/lib/payment-methods')return methods;
  if(n==='@/lib/ensure-payment-methods-schema')return methodsSchema;
  if(n==='@/lib/payment-receipt')return receipt;
  if(n==='@/lib/auth')return {getSession:async()=>session};
  if(n in extras)return extras[n];
  throw Error('Unknown dependency '+n);
 }});
 return exports;
}
const finance=load('lib/financeiro.ts');
const methods=load('lib/payment-methods.ts');
const methodsSchema=load('lib/ensure-payment-methods-schema.ts');
const receipt=load('lib/payment-receipt.ts');
const management=load('lib/payment-management.ts',{'@/lib/financeiro':finance});
const endpoint=load('app/api/processos/[id]/pagamentos/[pagamentoId]/route.ts',{'@/lib/payment-management':management});
const post=load('app/api/processos/[id]/pagamentos/route.ts',{
 '@/lib/financeiro':finance,
 '@/lib/payment-idempotency':{ensurePaymentIdempotencySchema:async()=>{},paymentRequestHash:async()=> 'request-hash'}
});
const cash=load('app/api/financeiro/fluxo-caixa/route.ts',{'@/lib/ensure-finance-schema':{ensureFinanceSchema:async()=>{}}});
const receiving=load('app/api/financeiro/receber/route.ts',{'@/lib/ensure-finance-schema':{ensureFinanceSchema:async()=>{}}});
try{
await pg.exec(`CREATE TABLE vendedores(id uuid PRIMARY KEY,nome text,ativo boolean DEFAULT true);
CREATE TABLE clientes(id uuid PRIMARY KEY,nome text,ativo boolean DEFAULT true);
CREATE TABLE processos(id uuid PRIMARY KEY,numero bigint,cliente_id uuid,fase text DEFAULT 'VENDA',ativo boolean DEFAULT true,status text DEFAULT 'LAYOUT_APROVACAO',valor_total numeric(12,2),valor_pago numeric(12,2),status_financeiro text,forma_pagamento text,parcelas_cartao integer,reposicao boolean DEFAULT false,atualizado_em timestamptz DEFAULT now(),data_prevista_entrega date,data_fechamento timestamptz,observacoes text);
CREATE TABLE pagamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid REFERENCES processos(id),forma text CHECK(forma IN ('PIX','CARTAO')),valor numeric(12,2),parcelas integer,comprovante_nome text,comprovante_path text,observacao text,registrado_por uuid,criado_em timestamptz DEFAULT now(),solicitacao_id uuid,solicitacao_hash text);
CREATE TABLE processo_historico(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid REFERENCES processos(id),tipo_evento text,descricao text,usuario_id uuid,dados_anteriores jsonb,dados_novos jsonb,criado_em timestamptz DEFAULT now());
CREATE TABLE repasses_cartao(id uuid,processo_id uuid,valor numeric,valor_bruto numeric,valor_liquido numeric,taxa numeric,modo_taxa text,data_repasse date,observacao text);
CREATE TABLE contas_receber(id uuid,cliente_id uuid,cliente_nome_manual text,descricao text,origem text,valor numeric,valor_pago numeric,vencimento date,status text,criado_em timestamptz,observacoes text);
CREATE TABLE recebimentos_manuais(id uuid,conta_receber_id uuid,criado_em timestamptz,valor numeric,observacao text);
CREATE TABLE contas_pagar(id uuid,descricao text);
CREATE TABLE pagamentos_contas_pagar(id uuid,conta_pagar_id uuid,criado_em timestamptz,valor numeric,observacao text);`);
await query('INSERT INTO vendedores(id,nome) VALUES($1,$2)',[session.userId,'Vendedor fictício']);
const id=randomUUID(),pay=randomUUID(),other=randomUUID(),originalRequest=randomUUID();
await query("INSERT INTO processos(id,numero,valor_total,valor_pago,status_financeiro,forma_pagamento) VALUES($1,999999,100,100,'PAGO','PIX')",[id]);
await query("INSERT INTO processos(id,numero,valor_total,valor_pago,status_financeiro) VALUES($1,999998,100,0,'PENDENTE')",[other]);
await query("INSERT INTO pagamentos(id,processo_id,forma,valor,comprovante_nome,comprovante_path,registrado_por,solicitacao_id,solicitacao_hash) VALUES($1,$2,'PIX',100,'comprovante-ficticio.png','/ficticio.png',$3,$4,'request-hash')",[pay,id,session.userId,originalRequest]);
const row=async()=> (await query('SELECT *,xmin::text AS versao FROM pagamentos WHERE id=$1',[pay])).rows[0];
const proc=async()=> (await query('SELECT * FROM processos WHERE id=$1',[id])).rows[0];
const audit=async()=> (await query('SELECT * FROM processo_historico WHERE processo_id=$1',[id])).rows;
const body=async(overrides={})=>({solicitacao_id:randomUUID(),versao:(await row()).versao,conferido:true,motivo:'Correção em teste isolado',forma:'PIX',valor:'60',parcelas:'1',observacao:'Conferido',...overrides});
const call=async(method,payload,processId=id)=>{
 const r=await endpoint[method](new Request('http://isolado.invalid/',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),{params:Promise.resolve({id:processId,pagamentoId:pay})});
 return {status:r.status,data:await r.json()};
};
let cases=0;const ok=label=>{cases++;console.log('OK '+label);};

let b=await body();const original=await row();
assert.equal((await call('PATCH',b)).status,200);
assert.equal(Number((await proc()).valor_pago),60);assert.equal((await proc()).status_financeiro,'PARCIAL');
assert.equal((await row()).comprovante_path,original.comprovante_path);assert.equal(new Date((await row()).criado_em).getTime(),new Date(original.criado_em).getTime());
assert.equal(Number((await audit())[0].dados_anteriores.pagamento.valor),100);ok('edição recalcula saldo e preserva comprovante/data/auditoria');
assert.equal((await call('PATCH',b)).data.ja_registrado,true);assert.equal((await audit()).length,1);ok('reenvio idêntico não duplica alteração');
assert.equal((await call('PATCH',{...b,valor:50})).status,409);ok('mesmo identificador com conteúdo diferente é rejeitado');
assert.equal((await call('PATCH',{...b,solicitacao_id:randomUUID()})).status,409);ok('versão antiga não sobrescreve outro lançamento');
for(const valor of ['-1','0','100.001','101','NaN','Infinity',''])assert.equal((await call('PATCH',await body({valor}))).status,400);
assert.equal(Number((await proc()).valor_pago),60);ok('valores inválidos, precisão e excesso de saldo bloqueados');
assert.equal((await call('PATCH',await body({conferido:false}))).status,400);
assert.equal((await call('DELETE',await body({motivo:''}))).status,400);ok('conferência e motivo obrigatórios');
assert.equal((await call('PATCH',await body(),other)).status,404);ok('pagamento não pode ser alterado por outro pedido');
let saved=session;session=null;assert.equal((await call('PATCH',await body())).status,401);session=saved;ok('sessão obrigatória');
const rollbackBody=await body({valor:'70'});failAudit=true;assert.equal((await call('PATCH',rollbackBody)).status,500);failAudit=false;
assert.equal(Number((await row()).valor),60);assert.equal(Number((await proc()).valor_pago),60);ok('falha de auditoria desfaz pagamento e saldo');
const lostBody=await body({valor:'65'});loseCommitResponse=true;assert.equal((await call('PATCH',lostBody)).data.resultado_incerto,true);
assert.equal((await call('PATCH',lostBody)).data.ja_registrado,true);assert.equal(Number((await proc()).valor_pago),65);ok('perda de resposta após commit recuperada sem duplicação');
const parallelBody=await body({valor:'75'});const results=await Promise.all([call('PATCH',parallelBody),call('PATCH',{...parallelBody,solicitacao_id:randomUUID(),valor:'80'})]);
assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);ok('solicitações concorrentes com mesma versão: somente uma grava');
assert.equal((await call('PATCH',await body({forma:'CARTAO',parcelas:4}))).status,400);
assert.equal((await call('PATCH',await body({forma:'CARTAO',parcelas:2,valor:'100'}))).status,200);
await query("INSERT INTO repasses_cartao(id,processo_id,valor,valor_bruto,valor_liquido,taxa,modo_taxa,data_repasse) VALUES($1,$2,95,100,95,5,'LIQUIDO',CURRENT_DATE)",[randomUUID(),id]);
assert.equal((await call('PATCH',await body({forma:'PIX',valor:'100'}))).status,409);
assert.equal((await call('DELETE',await body())).status,409);ok('parcelas inválidas e alterações incompatíveis com repasse bloqueadas');
await query('DELETE FROM repasses_cartao WHERE processo_id=$1',[id]);
assert.equal((await call('PATCH',await body({valor:'60',forma:'PIX'}))).status,200);
const cashBefore=await (await cash.GET(new Request('http://isolado.invalid/'))).json();assert.equal(cashBefore.resumo.entradas,60);
const receivable=await (await receiving.GET()).json();assert.equal(Number(receivable.contas.find(x=>x.id===id).saldo),40);ok('fluxo de caixa e contas a receber refletem edição');
const del=await body();assert.equal((await call('DELETE',del)).status,200);assert.equal(await row(),undefined);
assert.equal(Number((await proc()).valor_pago),0);assert.equal((await proc()).status_financeiro,'PENDENTE');assert.equal((await proc()).forma_pagamento,null);
const archived=(await audit()).find(x=>x.tipo_evento==='PAGAMENTO_EXCLUIDO');assert.equal(archived.dados_anteriores.pagamento.comprovante_path,'/ficticio.png');
assert.equal(archived.dados_anteriores.pagamento.solicitacao_id,originalRequest);ok('exclusão recalcula saldo e arquiva comprovante/identificador');
assert.equal((await call('DELETE',del)).data.ja_registrado,true);ok('exclusão repetida é idempotente');
const fd=new FormData();for(const [k,v] of Object.entries({forma:'PIX',valor:'100',parcelas:'1',recebimento_conferido:'true',solicitacao_id:originalRequest}))fd.set(k,v);
const replay=await post.POST(new Request('http://isolado.invalid/',{method:'POST',body:fd}),{params:Promise.resolve({id})});
assert.equal(replay.status,400);assert.match((await replay.json()).erro,/pagamento excluído/);assert.equal((await query('SELECT * FROM pagamentos')).rows.length,0);ok('POST atrasado não recria pagamento excluído');
assert.equal((await (await cash.GET(new Request('http://isolado.invalid/'))).json()).resumo.entradas,0);
assert.equal(Number((await (await receiving.GET()).json()).contas.find(x=>x.id===id).saldo),100);ok('caixa e recebíveis refletem exclusão');

for(const [name,bytes] of [['recibo.pdf',Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF')],['recibo.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')]]){
 const file=new File([bytes],name,{type:'application/octet-stream'});
 const validated=await receipt.validarComprovante(file);assert.ok(validated.mime.includes(name.endsWith('pdf')?'pdf':'png'));
 const f=new FormData();for(const [k,v] of Object.entries({forma:'PIX',valor:'25',parcelas:'1',recebimento_conferido:'true',solicitacao_id:randomUUID()}))f.set(k,v);f.set('comprovante',file);
 const created=await post.POST(new Request('http://isolado.invalid/',{method:'POST',body:f}),{params:Promise.resolve({id})});assert.equal(created.status,200,await created.text());
 const payment=(await query('SELECT *,xmin::text AS versao FROM pagamentos WHERE processo_id=$1 ORDER BY criado_em DESC',[id])).rows[0];assert.equal(payment.comprovante_nome,name);assert.deepEqual(await fsPromises.readFile(payment.comprovante_path),bytes);
 if(name.endsWith('pdf')){
  const png=new File([Buffer.from([137,80,78,71,13,10,26,10])],'novo.png',{type:''});
  const editData={solicitacao_id:randomUUID(),versao:payment.versao,conferido:true,motivo:'Anexar comprovante no teste',forma:'PIX',valor:'25',parcelas:'1',observacao:'Conferido'};
  const multipart=new FormData();multipart.set('dados',JSON.stringify(editData));multipart.set('comprovante',png);
  const edited=await endpoint.PATCH(new Request('http://isolado.invalid/',{method:'PATCH',body:multipart}),{params:Promise.resolve({id,pagamentoId:payment.id})});assert.equal(edited.status,200,await edited.text());
  const current=(await query('SELECT * FROM pagamentos WHERE id=$1',[payment.id])).rows[0];assert.equal(current.comprovante_nome,'novo.png');assert.equal(new Date(current.criado_em).getTime(),new Date(payment.criado_em).getTime());assert.equal(Number(current.valor),25);assert.deepEqual(await fsPromises.readFile(payment.comprovante_path),bytes);
 }
}
assert.equal(Number((await proc()).valor_pago),50);assert.equal((await query('SELECT count(*) AS n FROM pagamentos WHERE processo_id=$1',[id])).rows[0].n,2);ok('PDF e PNG com MIME genérico são gravados; edição anexa sem duplicar ou alterar data e pagamento');
await assert.rejects(()=>receipt.validarComprovante(new File(['texto'],'falso.pdf',{type:'application/pdf'})));ok('arquivo falso renomeado não é aceito');

for(const forma of ['PIX','DINHEIRO','CARTAO','CARTAO_DEBITO']){
 const key=randomUUID(),fd=new FormData();for(const [k,v] of Object.entries({forma,valor:'10',parcelas:forma==='CARTAO'?'3':'1',recebimento_conferido:'true',solicitacao_id:key}))fd.set(k,v);
 const response=await post.POST(new Request('http://isolado.invalid/',{method:'POST',body:fd}),{params:Promise.resolve({id})});assert.equal(response.status,200,await response.text());
 const entry=(await query('SELECT *,xmin::text AS versao FROM pagamentos WHERE solicitacao_id=$1',[key])).rows[0];assert.equal(entry.forma,forma);assert.equal(entry.parcelas,forma==='CARTAO'?3:forma==='CARTAO_DEBITO'?1:null);
 const changed={solicitacao_id:randomUUID(),versao:entry.versao,conferido:true,motivo:'Teste das quatro formas',forma,valor:'12',parcelas:forma==='CARTAO'?2:1};
 const edited=await endpoint.PATCH(new Request('http://isolado.invalid/',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(changed)}),{params:Promise.resolve({id,pagamentoId:entry.id})});assert.equal(edited.status,200,await edited.text());
 ok('registro e edição em '+forma+' preservam forma e parcelas');
}
assert.equal(Number((await proc()).valor_pago),98);
const caixaNovasFormas=await (await cash.GET(new Request('http://isolado.invalid/'))).json();assert.equal(caixaNovasFormas.resumo.entradas,74);ok('Pix e dinheiro entram no caixa; cartões aguardam repasse, sem duplicação');
const ui=ts.transpileModule(readFileSync('components/VendasLista.tsx','utf8'),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});assert.equal(ui.diagnostics.length,0);
console.log(`PAGAMENTOS: ${cases} cenários aprovados (${engine}). Nenhum dado real alterado.`);
}finally{await pg.close();await fsPromises.rm(receiptsDir,{recursive:true,force:true});}
