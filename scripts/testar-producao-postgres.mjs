import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import pg from 'pg';

assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PGDATABASE,'homologacao_ci');
assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));
assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool({host:process.env.PGHOST,port:5432,user:process.env.PGUSER,password:process.env.PGPASSWORD,database:'homologacao_ci',max:4});
const schema='ci_producao_'+randomUUID().replaceAll('-',''),q='"'+schema+'"';
const compile=(path,deps={})=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,Date,Intl,Request,Response,require(name){if(Object.hasOwn(deps,name))return deps[name];throw Error('Dependência inesperada: '+name)}},{filename:path});return exports};
const financeiro=compile('lib/financeiro.ts');
const production=compile('lib/production-start.ts',{'@/lib/financeiro':financeiro,'@/lib/prazo':compile('lib/prazo.ts'),'@/lib/estoque':compile('lib/estoque.ts')});
const tx=async(fn)=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query(`SET LOCAL search_path TO ${q},pg_catalog`);await c.query("SET LOCAL lock_timeout='3s'");await c.query("SET LOCAL statement_timeout='10s'");const out=await fn(c);const commit=await c.query('COMMIT');assert.equal(commit.command,'COMMIT','Transação abortada não pode parecer sucesso');return out}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}};
let created=false,passed=0,numero=4000;
const actor=randomUUID();
async function fixture({pago=0,ledger=pago,forma='PIX',reposicao=false,entrada=null,manual=false,stock=10,status='LAYOUT_APROVACAO'}={}){const id=randomUUID(),produto=randomUUID();await tx(async c=>{await c.query(`INSERT INTO processos(id,numero,fase,status,ativo,valor_total,valor_pago,forma_pagamento,reposicao,valor_entrada_acordado,liberacao_financeira_manual,prazo_dias_uteis) VALUES($1,$2,'VENDA',$3,true,100,$4,$5,$6,$7,$8,8)`,[id,numero++,status,pago,forma,reposicao,entrada,manual]);await c.query('INSERT INTO processo_itens(processo_id,produto_id,quantidade) VALUES($1,$2,2)',[id,produto]);await c.query('INSERT INTO estoque(produto_id,quantidade_atual) VALUES($1,$2)',[produto,stock]);if(ledger)await c.query('INSERT INTO pagamentos(processo_id,valor) VALUES($1,$2)',[id,ledger])});return{id,produto}}
const snap=f=>tx(async c=>(await c.query(`SELECT jsonb_build_object('p',(SELECT to_jsonb(p) FROM processos p WHERE id=$1),'estoque',(SELECT to_jsonb(e) FROM estoque e WHERE produto_id=$2),'movimentos',(SELECT COALESCE(jsonb_agg(to_jsonb(m)),'[]') FROM movimentacoes_estoque m WHERE produto_id=$2),'eventos',(SELECT COALESCE(jsonb_agg(to_jsonb(e)),'[]') FROM eventos_calendario e WHERE processo_id=$1),'historico',(SELECT COALESCE(jsonb_agg(to_jsonb(h)),'[]') FROM processo_historico h WHERE processo_id=$1)) AS data`,[f.id,f.produto])).rows[0].data);
async function caso(name,options,blocked){const f=await fixture(options),before=await snap(f);if(blocked){await assert.rejects(tx(c=>production.iniciarProducaoProcesso(c,f.id,actor)),blocked);assert.deepEqual(await snap(f),before)}else{await tx(c=>production.iniciarProducaoProcesso(c,f.id,actor));const after=await snap(f);assert.equal(after.p.status,'PRENSA');assert.equal(Number(after.estoque.quantidade_atual),Number(before.estoque.quantidade_atual)-2);assert.equal(after.movimentos.length,1);assert.equal(after.eventos.length,1);assert.equal(after.historico.length,1);assert.equal(after.historico[0].usuario_id,actor);await tx(c=>production.iniciarProducaoProcesso(c,f.id,actor));assert.deepEqual(await snap(f),after)}passed++;console.log('OK_PRODUCAO_POSTGRES:',name)}
try{
 await pool.query(`CREATE SCHEMA ${q}`);created=true;
 await tx(c=>c.query(`
 CREATE TABLE clientes(id uuid PRIMARY KEY,nome text);
 CREATE TABLE processos(id uuid PRIMARY KEY,numero integer,fase text,status text,ativo boolean,valor_total numeric(12,2),valor_pago numeric(12,2),forma_pagamento text,reposicao boolean,valor_entrada_acordado numeric(12,2),liberacao_financeira_manual boolean,prazo_dias_uteis integer,cliente_id uuid,equipe_empresa text,estoque_baixado_em timestamptz,data_inicio_producao timestamptz,data_prevista_entrega date,atualizado_em timestamptz);
 CREATE TABLE pagamentos(id uuid DEFAULT gen_random_uuid(),processo_id uuid REFERENCES processos(id),valor numeric(12,2));
 CREATE TABLE processo_itens(processo_id uuid REFERENCES processos(id),produto_id uuid,quantidade numeric);
 CREATE TABLE estoque(produto_id uuid PRIMARY KEY,quantidade_atual numeric,atualizado_em timestamptz);
 CREATE TABLE movimentacoes_estoque(id uuid DEFAULT gen_random_uuid(),produto_id uuid,tipo text,quantidade numeric,fornecedor_id uuid,valor numeric,usuario_id uuid,observacao text);
 CREATE TABLE eventos_calendario(id uuid DEFAULT gen_random_uuid(),processo_id uuid REFERENCES processos(id),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,origem text,concluido boolean,ativo boolean,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz);
 CREATE TABLE processo_historico(id uuid DEFAULT gen_random_uuid(),processo_id uuid REFERENCES processos(id),tipo_evento text,descricao text,usuario_id uuid,dados_novos jsonb);
 `));
 await caso('PIX sem entrada',{},/Pagamento insuficiente/);
 await caso('PIX abaixo de 60%',{pago:59.99},/Pagamento insuficiente/);
 await caso('PIX abaixo de 60% por dez centavos bloqueia',{pago:59.90},/Pagamento insuficiente/);
 await caso('PIX acima do limite por um centavo libera',{pago:60.01});
 await caso('PIX com 99 centavos abaixo do minimo bloqueia',{pago:59.01},/Pagamento insuficiente/);
 await caso('PIX com 1 real acima do minimo libera',{pago:61});
 await caso('PIX exatamente 60% libera',{pago:60});
 await caso('PIX 60%, estoque e calendário apenas uma vez',{pago:60});
 await caso('Entrada negociada abaixo do acordo',{pago:29.99,entrada:30},/Pagamento insuficiente/);
 await caso('Entrada negociada exatamente 30% libera',{pago:30,entrada:30});
 await caso('Entrada negociada um centavo acima libera',{pago:30.01,entrada:30});
 await caso('Entrada negociada um centavo abaixo bloqueia',{pago:29.99,entrada:30},/Pagamento insuficiente/);
 await caso('Entrada negociada de 30%',{pago:30,entrada:30});
 await caso('Exceção manual sem recebimento',{manual:true},/Pagamento insuficiente/);
 await caso('Exceção manual PIX com recebimento',{pago:10,manual:true});
 await caso('Cartão parcial não libera com exceção PIX',{pago:60,forma:'CARTAO',manual:true},/Pagamento insuficiente/);
 await caso('Cartão quitado',{pago:100,forma:'CARTAO'});
 await caso('Reposição parcial não libera com exceção',{pago:60,reposicao:true,manual:true},/Pagamento insuficiente/);
 await caso('Reposição quitada',{pago:100,reposicao:true});
 await caso('Estoque insuficiente registra saldo negativo e inicia producao',{pago:60,stock:1});
 await caso('Estoque exatamente igual ao consumo libera',{pago:60,stock:2});
 await caso('Estoque acima do consumo deixa saldo correto',{pago:60,stock:3});
 await caso('Estoque com saldo alto deixa quantidade correta',{pago:60,stock:100});
 await caso('Estoque negativo com recebimento insuficiente bloqueia',{pago:59.99,stock:-5},/Pagamento insuficiente/);
 await caso('Estoque zero com recebimento divergente bloqueia',{pago:60,ledger:59.99,stock:0},/diverg/i);
 await caso('Estoque negativo com entrada negociada libera',{pago:30,ledger:30,entrada:30,stock:-2});
 await caso('Estoque negativo com cartao parcial bloqueia',{pago:60,forma:'CARTAO',stock:-2},/Pagamento insuficiente/);
 await caso('Estoque negativo com cartao quitado libera',{pago:100,forma:'CARTAO',stock:-2});
 await caso('Reposicao quitada e estoque negativo libera',{pago:100,reposicao:true,stock:-5});
 await caso('Reposicao parcial e estoque negativo bloqueia',{pago:60,reposicao:true,stock:-5},/Pagamento insuficiente/);
 await caso('PIX sem entrada e estoque negativo bloqueia',{pago:0,stock:-5},/Pagamento insuficiente/);
 await caso('PIX exatamente 60% e estoque negativo libera',{pago:60,stock:-5});
 await caso('Entrada negociada um centavo abaixo e estoque negativo bloqueia',{pago:29.99,entrada:30,stock:-5},/Pagamento insuficiente/);
 await caso('Entrada negociada exatamente paga com estoque zero libera',{pago:30,entrada:30,stock:0});
 await caso('Cartao quitado e estoque zero libera',{pago:100,forma:'CARTAO',stock:0});
 await caso('Cartao parcial e estoque zero bloqueia',{pago:99.99,forma:'CARTAO',stock:0},/Pagamento insuficiente/);
 await caso('Reposicao quitada e estoque zero libera',{pago:100,reposicao:true,stock:0});
 await caso('Reposicao um centavo pendente com estoque zero bloqueia',{pago:99.99,reposicao:true,stock:0},/Pagamento insuficiente/);
 await caso('PIX liberacao manual com estoque negativo libera',{pago:10,manual:true,stock:-7});
 await caso('PIX liberacao manual sem pagamento e estoque negativo bloqueia',{pago:0,manual:true,stock:-7},/Pagamento insuficiente/);
 await caso('Reposicao quitada com saldo muito negativo libera',{pago:100,reposicao:true,stock:-100});
 await caso('PIX exatamente 60 com saldo muito negativo libera',{pago:60,stock:-100});
 await caso('PIX entrada abaixo 60 com saldo muito negativo bloqueia',{pago:59.99,stock:-100},/Pagamento insuficiente/);
 await caso('Entrada negociada de 30 com saldo muito negativo libera',{pago:30,entrada:30,stock:-100});
 await caso('Cartao quitado com saldo muito negativo libera',{pago:100,forma:'CARTAO',stock:-100});
 await caso('Cartao parcial com saldo muito negativo bloqueia',{pago:99.99,forma:'CARTAO',stock:-100},/Pagamento insuficiente/);
 await caso('PIX com um centavo pago e estoque negativo bloqueia',{pago:0.01,stock:-100},/Pagamento insuficiente/);
 await caso('PIX sem entrada com estoque zero bloqueia',{pago:0,stock:0},/Pagamento insuficiente/);
 await caso('PIX entrada negociada e estoque alto libera',{pago:30,entrada:30,stock:100});
 await caso('Cartao quitado e estoque alto libera',{pago:100,forma:'CARTAO',stock:100});
 await caso('Reposicao quitada e estoque alto libera',{pago:100,reposicao:true,stock:100});
 await caso('Pagamento divergente com estoque alto bloqueia',{pago:60,ledger:59.99,stock:100},/diverg/i);
 await caso('Estoque com valor negativo permite produzir',{pago:60,stock:-1});
 await caso('Estoque zero permite produzir com saldo negativo',{pago:60,stock:0});
 await caso('Estoque um item abaixo do consumo permite produzir',{pago:60,stock:1});
 const f=await fixture({pago:60});await Promise.all([tx(c=>production.iniciarProducaoProcesso(c,f.id,actor)),tx(c=>production.iniciarProducaoProcesso(c,f.id,actor))]);const a=await snap(f);assert.equal(a.movimentos.length,1);assert.equal(a.eventos.length,1);assert.equal(a.historico.length,1);assert.equal(Number(a.estoque.quantidade_atual),8);passed++;console.log('OK_PRODUCAO_POSTGRES: duas liberações simultâneas sem duplicidade');
 const limit=await fixture({pago:60,stock:2});
 await Promise.all([tx(c=>production.iniciarProducaoProcesso(c,limit.id,actor)),tx(c=>production.iniciarProducaoProcesso(c,limit.id,actor))]);
 const limitAfter=await snap(limit);
 assert.equal(Number(limitAfter.estoque.quantidade_atual),0);
 assert.equal(limitAfter.movimentos.length,1);
 assert.equal(limitAfter.eventos.length,1);
 assert.equal(limitAfter.historico.length,1);
 passed++;console.log('OK_PRODUCAO_POSTGRES: liberacoes simultaneas no limite exato sem estoque negativo');
 for(const saldoInicial of [0,1,-3,-100,100,-1000,1000]){
  const concorrente=await fixture({pago:60,stock:saldoInicial});
  await Promise.all([tx(c=>production.iniciarProducaoProcesso(c,concorrente.id,actor)),tx(c=>production.iniciarProducaoProcesso(c,concorrente.id,actor))]);
  const depois=await snap(concorrente);
  assert.equal(Number(depois.estoque.quantidade_atual),saldoInicial-2);
  assert.equal(depois.movimentos.length,1);
  assert.equal(depois.eventos.length,1);
  assert.equal(depois.historico.length,1);
  passed++;console.log('OK_PRODUCAO_POSTGRES: concorrencia com estoque inicial',saldoInicial,'sem baixa duplicada');
 }

 await caso('Cabeçalho pago sem recebimento não libera',{pago:60,ledger:0},/diverg/i);
 await caso('Cabeçalho PIX 60% com recebimento um centavo inferior não libera',{pago:60,ledger:59.99},/diverg/i);
 await caso('Cabeçalho de entrada negociada com recebimento um centavo inferior não libera',{pago:30,ledger:29.99,entrada:30},/diverg/i);
 await caso('Recebimentos acima do total não liberam',{pago:101},/incompatíveis/);
 const interrupted=await fixture({pago:60}),beforeInterrupted=await snap(interrupted);
 await tx(c=>c.query(`CREATE FUNCTION falhar_historico() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'CI falha de histórico'; END $$; CREATE TRIGGER ci_falha_historico BEFORE INSERT ON processo_historico FOR EACH ROW EXECUTE FUNCTION falhar_historico()`));
 await assert.rejects(tx(c=>production.iniciarProducaoProcesso(c,interrupted.id,actor)),/CI falha de histórico/);
 assert.deepEqual(await snap(interrupted),beforeInterrupted);
 await tx(c=>c.query('DROP TRIGGER ci_falha_historico ON processo_historico; DROP FUNCTION falhar_historico()'));
 passed++;console.log('OK_PRODUCAO_POSTGRES: falha de histórico propaga erro e desfaz estoque, status e calendário');
 // Handler HTTP real; sessão fictícia somente neste processo de CI.
 const db={connect:async()=>{const c=await pool.connect();await c.query(`SET search_path TO ${q},pg_catalog`);return c},query:async(...args)=>tx(c=>c.query(...args))};
 const vendas=compile('app/api/vendas/[id]/route.ts',{'@/lib/db':{db},'@/lib/auth':{getSession:async()=>({userId:actor,nome:'CI fictício'})},'@/lib/commercial-name':{nomeOuNull:()=>{throw Error('Não utilizado neste cenário')}},'@/lib/ensure-process-lifecycle-schema':{ensureProcessLifecycleSchema:async()=>{}},'@/lib/production-start':production,'@/lib/financeiro':financeiro,'@/lib/material-em-loja-notification':{notificarMaterialEmLoja:async()=>{throw Error('Mensagens externas proibidas no CI')}}});
 await tx(c=>c.query('ALTER TABLE processos ADD COLUMN vendedor_id uuid, ADD COLUMN observacoes text, ADD COLUMN status_financeiro text; ALTER TABLE processo_historico ADD COLUMN dados_anteriores jsonb'));
 for(const [nome,pago,ledger,expected,stock] of [['Entrega com ledger 1 centavo menor bloqueada',100,99.99,400],['Entrega com 1 centavo pendente bloqueada',99.99,99.99,400],['Entrega parcial bloqueada',60,60,400],['Cabeçalho quitado sem recebimento bloqueado',100,0,400],['Entrega quitada autorizada',100,100,200],['Entrega quitada com estoque negativo',100,100,200,-5],['Entrega parcial com estoque negativo bloqueada',60,60,400,-5],['Entrega divergente com estoque negativo bloqueada',100,99.99,400,-5]]){
  const f=await fixture({pago,ledger,stock:stock??10,status:'MATERIAL_EM_LOJA'});
  await tx(c=>c.query("INSERT INTO eventos_calendario(processo_id,origem,ativo,concluido) VALUES($1,'ENTREGA_AUTOMATICA',true,false)",[f.id]));
  const before=await snap(f);
  const response=await vendas.PATCH(new Request('http://ci.invalid/api/vendas/'+f.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:'ENTREGUE'})}),{params:Promise.resolve({id:f.id})});
  const body=await response.json();assert.equal(response.status,expected,JSON.stringify(body));
  const after=await snap(f);if(expected===400){assert.match(body.erro,/quitado/);assert.deepEqual(after,before)}else{assert.equal(after.p.status,'ENTREGUE');assert.equal(after.p.status_financeiro,'PAGO');assert.equal(after.eventos[0].concluido,true);assert.equal(after.historico[0].usuario_id,actor);assert.deepEqual(after.movimentos,before.movimentos)}
  passed++;console.log('OK_PRODUCAO_POSTGRES:',nome);
 }
 const statusRoute=compile('app/api/processos/[id]/status/route.ts',{'@/lib/db':{db},'@/lib/auth':{getSession:async()=>({userId:actor,nome:'CI fictício'})},'@/lib/processo':compile('lib/processo.ts',{'@/lib/financeiro':financeiro}),'@/lib/ensure-process-lifecycle-schema':{ensureProcessLifecycleSchema:async()=>{}},'@/lib/production-start':production,'@/lib/material-em-loja-notification':{notificarMaterialEmLoja:async()=>{throw Error('Mensagens externas proibidas no CI')}}});
 for(const [nome,pago,ledger,expected,stock] of [['Status com ledger 1 centavo menor bloqueado',100,99.99,400],['Status com 1 centavo pendente bloqueado',99.99,99.99,400],['Status entrega parcial bloqueado',60,60,400],['Status cabeçalho quitado sem recebimento bloqueado',100,0,400],['Status entrega quitada autorizada',100,100,200],['Status entrega quitada com estoque negativo',100,100,200,-5],['Status entrega parcial com estoque negativo bloqueada',60,60,400,-5],['Status entrega divergente com estoque negativo bloqueada',100,99.99,400,-5]]){
  const f=await fixture({pago,ledger,stock:stock??10,status:'MATERIAL_EM_LOJA'}),before=await snap(f);
  const response=await statusRoute.POST(new Request('http://ci.invalid/api/processos/'+f.id+'/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:'ENTREGUE'})}),{params:Promise.resolve({id:f.id})});const body=await response.json();assert.equal(response.status,expected,JSON.stringify(body));
  const after=await snap(f);if(expected===400){assert.match(body.erro,/quitado|diverg/i);assert.deepEqual(after,before)}else{assert.equal(after.p.status,'ENTREGUE');assert.equal(after.historico[0].usuario_id,actor)}passed++;console.log('OK_PRODUCAO_POSTGRES:',nome);
 }

 // Cancelamento não representa estorno bancário nem devolução automática de material.
 for(const [nome,options,body,expected] of [
  ['Cancelar venda sem produção',{},{status:'CANCELADA'},200],
  ['Cancelar preserva entrada já recebida',{pago:60},{status:'CANCELADA'},200],
  ['Cancelar após baixa de estoque bloqueado',{pago:60,baixado:true,status:'PRENSA'},{status:'CANCELADA'},400],
  ['Reativar com estoque já baixado bloqueado',{pago:60,baixado:true,status:'CANCELADA'},{status:'LAYOUT_APROVACAO'},400],
  ['Venda inativa não pode mudar status',{inactive:true},{status:'CANCELADA'},400],
  ['Orçamento não usa endpoint de status da venda',{orcamento:true},{status:'CANCELADA'},400],
  ['Produção legada sem marcador não permite cancelamento direto',{pago:60,status:'COSTURA'},{status:'CANCELADA'},400]
 ]){
  const f=await fixture(options);
  await tx(async c=>{if(options.baixado)await c.query('UPDATE processos SET estoque_baixado_em=now() WHERE id=$1',[f.id]);if(options.inactive)await c.query('UPDATE processos SET ativo=false WHERE id=$1',[f.id]);if(options.orcamento)await c.query("UPDATE processos SET fase='ORCAMENTO' WHERE id=$1",[f.id])});
  const before=await snap(f),ledgerBefore=await tx(async c=>(await c.query('SELECT * FROM pagamentos WHERE processo_id=$1 ORDER BY id',[f.id])).rows);
  const response=await statusRoute.POST(new Request('http://ci.invalid/api/processos/'+f.id+'/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{params:Promise.resolve({id:f.id})});const result=await response.json();assert.equal(response.status,expected,nome+': '+JSON.stringify(result));
  const after=await snap(f);if(expected===400)assert.deepEqual(after,before);else{assert.equal(after.p.status,body.status);assert.equal(after.historico.length,1);assert.equal(after.historico[0].usuario_id,actor);assert.deepEqual(after.estoque,before.estoque);assert.deepEqual(after.movimentos,before.movimentos);assert.equal(after.p.valor_pago,before.p.valor_pago)}
  assert.deepEqual(await tx(async c=>(await c.query('SELECT * FROM pagamentos WHERE processo_id=$1 ORDER BY id',[f.id])).rows),ledgerBefore);
  passed++;console.log('OK_PRODUCAO_POSTGRES:',nome);
 }


 for(const [nome,options,body,expected] of [
  ['Vendas cancela antes de produzir',{},{status:'CANCELADA'},200],
  ['Vendas cancela preservando entrada',{pago:60},{status:'CANCELADA'},200],
  ['Vendas impede cancelar com estoque baixado',{pago:60,baixado:true,status:'PRENSA'},{status:'CANCELADA'},400],
  ['Vendas impede cancelar produção legada sem marcador',{pago:60,status:'COSTURA'},{status:'CANCELADA'},400],
  ['Vendas impede reativar com estoque baixado',{pago:60,baixado:true,status:'CANCELADA'},{status:'LAYOUT_APROVACAO'},400]
 ]){
  const f=await fixture(options);if(options.baixado)await tx(c=>c.query('UPDATE processos SET estoque_baixado_em=now() WHERE id=$1',[f.id]));
  const before=await snap(f),paymentsBefore=await tx(async c=>(await c.query('SELECT * FROM pagamentos WHERE processo_id=$1 ORDER BY id',[f.id])).rows);
  const response=await vendas.PATCH(new Request('http://ci.invalid/api/vendas/'+f.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{params:Promise.resolve({id:f.id})});const result=await response.json();assert.equal(response.status,expected,nome+': '+JSON.stringify(result));const after=await snap(f);
  if(expected===400)assert.deepEqual(after,before);else{assert.equal(after.p.status,body.status);assert.equal(after.historico[0].usuario_id,actor);assert.deepEqual(after.estoque,before.estoque);assert.deepEqual(after.movimentos,before.movimentos);assert.equal(after.p.valor_pago,before.p.valor_pago)}
  assert.deepEqual(await tx(async c=>(await c.query('SELECT * FROM pagamentos WHERE processo_id=$1 ORDER BY id',[f.id])).rows),paymentsBefore);passed++;console.log('OK_PRODUCAO_POSTGRES:',nome);
 }
 const cancelInterrupted=await fixture({pago:60}),cancelBefore=await snap(cancelInterrupted);
 await tx(c=>c.query(`CREATE FUNCTION falhar_cancelamento() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'CI falha cancelamento'; END $$; CREATE TRIGGER ci_falha_cancelamento BEFORE INSERT ON processo_historico FOR EACH ROW EXECUTE FUNCTION falhar_cancelamento()`));
 const canceledResponse=await statusRoute.POST(new Request('http://ci.invalid/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:'CANCELADA'})}),{params:Promise.resolve({id:cancelInterrupted.id})});
 assert.equal(canceledResponse.status,400);assert.match((await canceledResponse.json()).erro,/CI falha cancelamento/);assert.deepEqual(await snap(cancelInterrupted),cancelBefore);
 await tx(c=>c.query('DROP TRIGGER ci_falha_cancelamento ON processo_historico; DROP FUNCTION falhar_cancelamento()'));passed++;console.log('OK_PRODUCAO_POSTGRES: falha de histórico reverte cancelamento');

 console.log('PRODUCAO_POSTGRES_REAL:',passed,'cenários aprovados');
}finally{if(created){await pool.query(`DROP SCHEMA ${q} CASCADE`);assert.equal((await pool.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0);console.log('PRODUCAO_POSTGRES_LIMPEZA: SUCCESS')}await pool.end()}
