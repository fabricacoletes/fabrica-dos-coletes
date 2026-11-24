import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import nodePath from 'node:path';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import pg from 'pg';

// Somente PostgreSQL efêmero do GitHub Actions, nunca DATABASE_URL da aplicação.
assert.equal(process.env.CI,'true','Teste restrito ao CI');
assert.equal(process.env.GITHUB_ACTIONS,'true','Teste restrito ao GitHub Actions');
assert.equal(process.env.PGDATABASE,'homologacao_ci');
assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));
assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool({host:process.env.PGHOST,port:5432,user:process.env.PGUSER,password:process.env.PGPASSWORD,database:'homologacao_ci',max:4});
const schema='ci_conversao_'+randomUUID().replaceAll('-',''),quoted='"'+schema+'"';
const compile=(path,deps={})=>{
 const exports={};
 const code=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(code,{exports,Date,Request,Response,File,FormData,Buffer,process:{env:{UPLOAD_DIR:'/ci-sem-arquivos'}},require(name){if(Object.hasOwn(deps,name))return deps[name];throw Error('Dependência inesperada: '+name)}},{filename:path});return exports;
};
// Calendar/label synchronization has a separate integration suite. This fixture
// exercises conversion, ledger locks and rollback without external side effects.
const common={
 '@/lib/payment-methods':compile('lib/payment-methods.ts'),
 '@/lib/payment-date':compile('lib/payment-date.ts'),
 '@/lib/payment-receipt':compile('lib/payment-receipt.ts',{crypto:{createHash},path:{default:nodePath}}),
 '@/lib/order-stage-sync':{sincronizarEtapaPedido:async()=>{}},
 '@/lib/order-reposicao-label':{aplicarEtiquetaReposicaoPedido:async()=>{}},
 '@/lib/order-reposicao-stage':{iniciarDigitacaoReposicao:async()=>{throw Error('Replacement outside financial fixture');}},
 '@/lib/replacement-payment-calendar':{sincronizarAgendaReposicao:async(c,id)=>{const p=(await c.query('SELECT reposicao FROM processos WHERE id=$1',[id])).rows[0];assert.ok(!p?.reposicao,'Replacement outside financial fixture');}},
 '@/lib/private-file-storage':{writeStoredFile:async()=>{throw Error('Receipt write outside metadata-only fixture');}},
};
const {converterOrcamento}=compile('lib/orcamento-conversao.ts',{...common,'@/lib/quote-total':compile('lib/quote-total.ts'),'@/lib/financeiro':compile('lib/financeiro.ts')});
let created=false,numero=3000,passed=0;
const connection=async()=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query(`SET LOCAL search_path TO ${quoted},pg_catalog`);await c.query("SET LOCAL lock_timeout='3s'");await c.query("SET LOCAL statement_timeout='10s'");return c}catch(e){c.release(true);throw e}};
const transaction=async(fn)=>{const c=await connection();let discard=false;try{const value=await fn(c);await c.query('COMMIT');return value}catch(e){try{await c.query('ROLLBACK')}catch{discard=true}throw e}finally{c.release(discard)}};
const snapshot=async(id)=>transaction(async c=>(await c.query(`SELECT jsonb_build_object('processo',(SELECT to_jsonb(p) FROM processos p WHERE id=$1),'pagamentos',(SELECT COALESCE(jsonb_agg(to_jsonb(g) ORDER BY id),'[]') FROM pagamentos g WHERE processo_id=$1),'historico',(SELECT COALESCE(jsonb_agg(to_jsonb(h) ORDER BY id),'[]') FROM processo_historico h WHERE processo_id=$1)) AS data`,[id])).rows[0].data);
async function fixture({total=100,pago=0,ledger=[],ativo=true,status='LAYOUT_APROVACAO',desconto=0,itemTotal=100}={}){
 const id=randomUUID(),usuario=randomUUID(),n=numero++;
 await transaction(async c=>{
  await c.query("INSERT INTO processos(id,numero,fase,status,ativo,valor_total,valor_pago,desconto_total,status_financeiro) VALUES($1,$2,'ORCAMENTO',$3,$4,$5,$6,$7,'PENDENTE')",[id,n,status,ativo,total,pago,desconto]);
  await c.query('INSERT INTO processo_itens(id,processo_id,subtotal) VALUES($1,$2,$3)',[randomUUID(),id,itemTotal]);
  for(const valor of ledger)await c.query('INSERT INTO pagamentos(id,processo_id,valor,usuario_id) VALUES($1,$2,$3,$4)',[randomUUID(),id,valor,usuario]);
 });return {id,usuario,numero:n};
}
async function caso(nome,options={},expectedError=null,forma='PIX',parcelas=1){
 const f=await fixture(options),before=await snapshot(f.id);
 if(expectedError){await assert.rejects(transaction(c=>converterOrcamento(c,f.id,f.usuario,forma,parcelas,false)),e=>expectedError.test(e.message));assert.deepEqual(await snapshot(f.id),before)}
 else{
  const result=await transaction(c=>converterOrcamento(c,f.id,f.usuario,forma,parcelas,false)),after=await snapshot(f.id);
  assert.equal(result.numero,f.numero);assert.equal(after.processo.numero,f.numero);assert.equal(after.processo.fase,'VENDA');assert.equal(after.processo.status,'LAYOUT_APROVACAO');
  assert.equal(Number(after.processo.valor_pago),Number(before.processo.valor_pago));assert.equal(Number(after.processo.valor_total),Number(before.processo.valor_total));assert.deepEqual(after.pagamentos,before.pagamentos);
  assert.equal(after.processo.status_financeiro,options.pago===100?'PAGO':options.pago>0?'PARCIAL':'PENDENTE');
  assert.equal(after.processo.forma_pagamento,forma);assert.equal(after.processo.parcelas_cartao,forma==='CARTAO'?parcelas:null);
  assert.equal(after.historico.length,1);assert.equal(after.historico[0].usuario_id,f.usuario);assert.equal(after.historico[0].tipo_evento,'CONVERSAO');
 }
 passed++;console.log('OK_POSTGRES:',nome);
}
try{
 await pool.query(`CREATE SCHEMA ${quoted}`);created=true;
 await transaction(async c=>{await c.query(`
 CREATE TABLE processos(id uuid PRIMARY KEY,numero integer UNIQUE NOT NULL,fase text NOT NULL,status text NOT NULL,ativo boolean NOT NULL,valor_total numeric(12,2) NOT NULL,valor_pago numeric(12,2) NOT NULL,desconto_total numeric(12,2),prazo_dias_uteis integer,data_fechamento timestamptz,data_prevista_entrega timestamptz,forma_pagamento text,parcelas_cartao integer,reposicao boolean,status_financeiro text,atualizado_em timestamptz);
 CREATE TABLE processo_itens(id uuid PRIMARY KEY,processo_id uuid NOT NULL REFERENCES processos(id),subtotal numeric(12,2) NOT NULL);
 CREATE TABLE pagamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid NOT NULL REFERENCES processos(id),valor numeric(12,2) NOT NULL,usuario_id uuid,forma text,parcelas integer,comprovante_nome text,comprovante_path text,observacao text,registrado_por uuid,solicitacao_id uuid,solicitacao_hash text,criado_em timestamptz DEFAULT now());
 CREATE TABLE processo_historico(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,processo_id uuid NOT NULL REFERENCES processos(id),tipo_evento text NOT NULL,descricao text NOT NULL,usuario_id uuid NOT NULL,dados_anteriores jsonb,dados_novos jsonb);
 CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,processo_id uuid REFERENCES processos(id));
 CREATE TABLE whatsapp_thread_mensagens(id uuid PRIMARY KEY,thread_id uuid REFERENCES whatsapp_threads(id),direcao text,tipo text,media_id text,media_path text,mime_type text,nome_arquivo text,texto text,excluido_em timestamptz);
 `)});
 await caso('Sem pagamento');
 await caso('Pagamento parcial com dois recebimentos preservados',{pago:60,ledger:[30,30]});
 await caso('Quitação preservada',{pago:100,ledger:[100]});
 await caso('Orçamento inativo',{ativo:false},/não encontrado/);
 await caso('Orçamento cancelado',{status:'CANCELADA'},/cancelado/);
 await caso('Resumo divergente do ledger',{pago:40,ledger:[60]},/diverge/);
 await caso('Recebimento excedente',{pago:110,ledger:[110]},/divergentes/);
 await caso('Cartão em três parcelas sem confirmar recebimento',{},null,'CARTAO',3);
 await caso('Cartão acima de três parcelas',{},/inválido/,'CARTAO',4);
 await caso('Total zero',{total:0},/positivo/);
 await caso('Desconto líquido válido',{total:90,desconto:10,itemTotal:100});
 await caso('Desconto legado exige salvar primeiro',{total:100,desconto:10,itemTotal:100},/salve/);
 await caso('Desconto excedente',{total:90,desconto:110,itemTotal:100},/superar/);
 const interrupted=await fixture({pago:60,ledger:[60]}),before=await snapshot(interrupted.id);let updated=false;
 await assert.rejects(transaction(c=>converterOrcamento({query:async(sql,args)=>{
  if(sql.includes('INSERT INTO processo_historico')){assert.equal(updated,true);return c.query('SELECT 1/0')}
  const r=await c.query(sql,args);if(sql.includes('UPDATE processos'))updated=true;return r;
 }},interrupted.id,interrupted.usuario,'PIX',1,false)),e=>e.code==='22012');
 assert.equal(updated,true);assert.deepEqual(await snapshot(interrupted.id),before);passed++;console.log('OK_POSTGRES: Falha SQL após UPDATE reverte conversão e preserva ledger/histórico');
 const race=await fixture({pago:60,ledger:[60]}),raceBefore=await snapshot(race.id);
 const results=await Promise.allSettled([transaction(c=>converterOrcamento(c,race.id,race.usuario,'PIX',1,false)),transaction(c=>converterOrcamento(c,race.id,race.usuario,'PIX',1,false))]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const failure=results.find(r=>r.status==='rejected');assert.match(failure.reason.message,/já foi convertido/);
 const after=await snapshot(race.id);assert.equal(after.processo.fase,'VENDA');assert.equal(after.processo.numero,race.numero);assert.equal(after.historico.length,1);assert.equal(after.historico[0].usuario_id,race.usuario);assert.deepEqual(after.pagamentos,raceBefore.pagamentos);
 passed++;console.log('OK_POSTGRES: Duas conversões concorrentes geram uma venda e um histórico');

 // Handler real; somente a sessão de CI e o download externo são substituídos.
 // Não certifica middleware, login, rede HTTP nem o banco implantado.
 const actor=randomUUID();let failHistory=false,paymentInserted=false,conversionUpdated=false,dbCalls=0;
 const db={
  async query(sql,args){dbCalls++;return transaction(c=>c.query(sql,args))},
  async connect(){
   const c=await pool.connect();
   return {async query(sql,args){
    if(sql.trim()==='BEGIN'){
     await c.query('BEGIN');await c.query(`SET LOCAL search_path TO ${quoted},pg_catalog`);
     await c.query("SET LOCAL lock_timeout='3s'");return c.query("SET LOCAL statement_timeout='10s'");
    }
    if(failHistory&&/INSERT INTO processo_historico/.test(sql)&&sql.includes('PAGAMENTO_WHATSAPP_MANUAL')){
     assert.equal(paymentInserted,true);assert.equal(conversionUpdated,true);return c.query('SELECT 1/0');
    }
    const r=await c.query(sql,args);
    if(/INSERT INTO pagamentos/.test(sql))paymentInserted=true;
    if(/UPDATE processos/.test(sql))conversionUpdated=true;
    return r;
   },release(){c.release()}};
  }
 };
 const {POST}=compile('app/api/whatsapp/mensagens/[id]/pagamento/route.ts',{
  ...common,'@/lib/db':{db},'@/lib/auth':{getSession:async()=>({userId:actor})},
  '@/lib/financeiro':compile('lib/financeiro.ts'),'@/lib/orcamento-conversao':{converterOrcamento},
  '@/lib/meta-whatsapp-media':{baixarMidiaWhatsapp:async()=>{throw Error('Download externo proibido neste teste')}}
 });
 async function mensagem(f){const id=randomUUID(),thread=randomUUID();await transaction(async c=>{
  await c.query('INSERT INTO whatsapp_threads(id,processo_id) VALUES($1,$2)',[thread,f.id]);
  await c.query("INSERT INTO whatsapp_thread_mensagens(id,thread_id,direcao,tipo,media_path,nome_arquivo) VALUES($1,$2,'ENTRADA','IMAGE',$3,'fixture-ci.png')",[id,thread,'/ci-ficticio/'+id+'.png']);
 });return {id,thread};}
 const send=async(m,valor,extra={})=>{const r=await POST(new Request('http://ci.invalid/pagamento',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({valor,forma:'PIX',data_pagamento:'2000-01-01',recebimento_conferido:true,...extra})}),{params:Promise.resolve({id:m.id})});return {status:r.status,body:await r.json()}};
 const ok=nome=>{passed++;console.log('OK_HANDLER_POSTGRES:',nome)};
 const partial=await fixture(),m1=await mensagem(partial),initial=await snapshot(partial.id),calls=dbCalls;
 assert.equal((await send(m1,60,{recebimento_conferido:false})).status,400);assert.equal(dbCalls,calls);assert.deepEqual(await snapshot(partial.id),initial);ok('Sem conferência manual não consulta nem altera o banco');
 let response=await send(m1,60);assert.equal(response.status,200);assert.equal(response.body.convertido_em_venda,true);assert.equal(response.body.numero,partial.numero);
 let state=await snapshot(partial.id);assert.equal(state.processo.fase,'VENDA');assert.equal(Number(state.processo.valor_pago),60);assert.equal(state.processo.status_financeiro,'PARCIAL');assert.equal(state.pagamentos.length,1);assert.equal(state.pagamentos[0].registrado_por,actor);assert.equal(state.historico.length,2);assert.ok(state.historico.every(h=>h.usuario_id===actor));ok('Entrada parcial converte e preserva número, ledger e funcionário');
 const beforeDuplicate=await snapshot(partial.id);assert.equal((await send(m1,20)).status,400);assert.deepEqual(await snapshot(partial.id),beforeDuplicate);ok('Repetição da mesma mensagem preserva todos os dados');
 const other=await fixture(),otherBefore=await snapshot(other.id);
 await transaction(c=>c.query('UPDATE whatsapp_threads SET processo_id=$1 WHERE id=$2',[other.id,m1.thread]));
 response=await send(m1,20);assert.equal(response.status,400);assert.match(response.body.erro,/mensagem já foi utilizada/);assert.deepEqual(await snapshot(other.id),otherBefore);
 await transaction(c=>c.query('UPDATE whatsapp_threads SET processo_id=$1 WHERE id=$2',[partial.id,m1.thread]));ok('Mensagem usada em outro pedido é rejeitada globalmente');
 const m2=await mensagem(partial);assert.equal((await send(m2,40)).status,200);state=await snapshot(partial.id);assert.equal(Number(state.processo.valor_pago),100);assert.equal(state.processo.status_financeiro,'PAGO');assert.equal(state.pagamentos.length,2);assert.equal(state.historico.filter(h=>h.tipo_evento==='CONVERSAO').length,1);assert.equal(state.historico.filter(h=>h.tipo_evento==='PAGAMENTO_WHATSAPP_MANUAL').length,2);ok('Mensagem independente quita saldo sem nova conversão');
 for(const [name,amounts,same,expectedPaid,expectedSuccess] of [
  ['Mesma mensagem simultânea',[30,30],true,30,1],
  ['Mensagens simultâneas acima do saldo',[60,60],false,60,1],
  ['Mensagens simultâneas quitam sem exceder',[40,60],false,100,2]
 ]){
  const f=await fixture(),a=await mensagem(f),b=same?a:await mensagem(f);
  const results=await Promise.all([send(a,amounts[0]),send(b,amounts[1])]);
  assert.equal(results.filter(r=>r.status===200).length,expectedSuccess);assert.ok(results.every(r=>[200,400].includes(r.status)));
  const after=await snapshot(f.id);assert.equal(Number(after.processo.valor_pago),expectedPaid);assert.equal(after.pagamentos.length,expectedSuccess);assert.equal(after.pagamentos.reduce((sum,p)=>sum+Number(p.valor),0),expectedPaid);assert.equal(after.historico.filter(h=>h.tipo_evento==='CONVERSAO').length,1);assert.equal(after.historico.filter(h=>h.tipo_evento==='PAGAMENTO_WHATSAPP_MANUAL').length,expectedSuccess);ok(name);
 }
 const divergence=await fixture({pago:40,ledger:[60]}),dm=await mensagem(divergence),divBefore=await snapshot(divergence.id);
 assert.equal((await send(dm,10)).status,400);assert.deepEqual(await snapshot(divergence.id),divBefore);ok('Divergência financeira bloqueia recebimento sem efeitos');
 const card=await fixture(),cm=await mensagem(card),cardBefore=await snapshot(card.id);
 assert.equal((await send(cm,100,{forma:'CARTAO',parcelas:4})).status,400);assert.deepEqual(await snapshot(card.id),cardBefore);ok('Cartão acima de três parcelas rejeitado');
 assert.equal((await send(cm,100,{forma:'CARTAO',parcelas:3})).status,200);state=await snapshot(card.id);assert.equal(state.processo.parcelas_cartao,3);assert.equal(state.pagamentos[0].parcelas,3);assert.equal(state.processo.status_financeiro,'PAGO');ok('Cartão em três parcelas registrado apenas após confirmação manual');
 const rollback=await fixture(),rm=await mensagem(rollback),rollbackBefore=await snapshot(rollback.id);
 paymentInserted=false;conversionUpdated=false;failHistory=true;
 try{assert.equal((await send(rm,60)).status,400)}finally{failHistory=false}
 assert.equal(paymentInserted,true);assert.equal(conversionUpdated,true);assert.deepEqual(await snapshot(rollback.id),rollbackBefore);ok('Falha SQL após pagamento e conversão reverte ledger, venda e históricos');

 // Endpoint real de pagamentos manuais: idempotência e concorrência com PostgreSQL.
 await transaction(c=>c.query('CREATE UNIQUE INDEX pagamentos_solicitacao_unica ON pagamentos(processo_id,solicitacao_id) WHERE solicitacao_id IS NOT NULL'));
 const cryptoDeps={randomUUID,createHash};
 const idempotency=compile('lib/payment-idempotency.ts',{'@/lib/db':{db},crypto:cryptoDeps});
 const noFile=async()=>{throw Error('Acesso a arquivos proibido nesta bateria')};
 const paymentMethodsSchema=compile('lib/ensure-payment-methods-schema.ts',{'@/lib/db':{db}});
 const {POST:manualPOST}=compile('app/api/processos/[id]/pagamentos/route.ts',{
  '@/lib/ensure-payment-methods-schema':paymentMethodsSchema,'@/lib/payment-idempotency':idempotency,crypto:cryptoDeps,'fs/promises':{mkdir:noFile,writeFile:noFile,unlink:noFile},path:{default:nodePath},
  ...common,'@/lib/db':{db},'@/lib/auth':{getSession:async()=>({userId:actor})},'@/lib/financeiro':compile('lib/financeiro.ts')
 });
 const manualSale=async()=>{const f=await fixture();await transaction(c=>converterOrcamento(c,f.id,actor,'PIX',1,false));return f};
 const manualSend=async(f,key,valor,extras={})=>{const data=new FormData();for(const [k,v] of Object.entries({forma:'PIX',valor,parcelas:1,data_pagamento:'2000-01-01',recebimento_conferido:'true',solicitacao_id:key,...extras}))data.set(k,String(v));const r=await manualPOST(new Request('http://ci.invalid/pagamentos',{method:'POST',body:data}),{params:Promise.resolve({id:f.id})});return{status:r.status,body:await r.json()}};
 const manual=await manualSale(),manualKey=randomUUID(),manualBefore=await snapshot(manual.id);
 assert.equal((await manualSend(manual,manualKey,30,{recebimento_conferido:'false'})).status,400);assert.deepEqual(await snapshot(manual.id),manualBefore);ok('Pagamento manual exige conferência no handler real');
 assert.equal((await manualSend(manual,manualKey,30)).status,200);let manualAfter=await snapshot(manual.id);assert.equal(manualAfter.pagamentos.length,1);assert.equal(Number(manualAfter.processo.valor_pago),30);ok('Pagamento manual grava ledger e saldo transacional');
 const repeat=await manualSend(manual,manualKey,30);assert.equal(repeat.status,200);assert.equal(repeat.body.ja_registrado,true);assert.deepEqual(await snapshot(manual.id),manualAfter);ok('Reenvio da mesma solicitação não duplica pagamento');
 assert.equal((await manualSend(manual,manualKey,20)).status,400);assert.deepEqual(await snapshot(manual.id),manualAfter);ok('Mesma solicitação com valor diferente rejeitada sem efeitos');
 const same=await manualSale(),sameKey=randomUUID(),sameResults=await Promise.all([manualSend(same,sameKey,10),manualSend(same,sameKey,10)]);
 assert.ok(sameResults.every(r=>r.status===200));assert.equal(sameResults.filter(r=>r.body.ja_registrado).length,1);manualAfter=await snapshot(same.id);assert.equal(manualAfter.pagamentos.length,1);assert.equal(Number(manualAfter.processo.valor_pago),10);ok('Duas solicitações manuais simultâneas idênticas geram um recebimento');
 const excess=await manualSale(),excessResults=await Promise.all([manualSend(excess,randomUUID(),60),manualSend(excess,randomUUID(),60)]);
 assert.equal(excessResults.filter(r=>r.status===200).length,1);assert.equal(excessResults.filter(r=>r.status===400).length,1);manualAfter=await snapshot(excess.id);assert.equal(manualAfter.pagamentos.length,1);assert.equal(Number(manualAfter.processo.valor_pago),60);ok('Pagamentos manuais simultâneos não ultrapassam saldo');
 const invalidCard=await manualSale(),invalidBefore=await snapshot(invalidCard.id);
 assert.equal((await manualSend(invalidCard,randomUUID(),100,{forma:'CARTAO',parcelas:4})).status,400);assert.deepEqual(await snapshot(invalidCard.id),invalidBefore);ok('Handler manual rejeita cartão acima de três parcelas');
}finally{
 try{if(created){await pool.query(`DROP SCHEMA ${quoted} CASCADE`);const r=await pool.query('SELECT oid FROM pg_namespace WHERE nspname=$1',[schema]);assert.equal(r.rows.length,0);console.log('LIMPEZA_POSTGRES: schema e todas as fixtures removidos')}}finally{await pool.end()}
}
console.log('CONVERSAO_POSTGRES_REAL:',passed,'cenários aprovados; conversão e handler reais, sessão fictícia de CI e transações PostgreSQL; sem rede HTTP, login ou integrações externas');
