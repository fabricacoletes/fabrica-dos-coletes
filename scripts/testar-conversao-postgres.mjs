import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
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
 vm.runInNewContext(code,{exports,Date,require(name){if(Object.hasOwn(deps,name))return deps[name];throw Error('Dependência inesperada: '+name)}},{filename:path});return exports;
};
const {converterOrcamento}=compile('lib/orcamento-conversao.ts',{'@/lib/quote-total':compile('lib/quote-total.ts'),'@/lib/financeiro':compile('lib/financeiro.ts')});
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
 CREATE TABLE pagamentos(id uuid PRIMARY KEY,processo_id uuid NOT NULL REFERENCES processos(id),valor numeric(12,2) NOT NULL,usuario_id uuid NOT NULL);
 CREATE TABLE processo_historico(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,processo_id uuid NOT NULL REFERENCES processos(id),tipo_evento text NOT NULL,descricao text NOT NULL,usuario_id uuid NOT NULL,dados_anteriores jsonb,dados_novos jsonb);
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
}finally{
 try{if(created){await pool.query(`DROP SCHEMA ${quoted} CASCADE`);const r=await pool.query('SELECT oid FROM pg_namespace WHERE nspname=$1',[schema]);assert.equal(r.rows.length,0);console.log('LIMPEZA_POSTGRES: schema e todas as fixtures removidos')}}finally{await pool.end()}
}
console.log('CONVERSAO_POSTGRES_REAL:',passed,'cenários aprovados; função real, helpers reais e transações PostgreSQL; sem HTTP ou integrações externas');
