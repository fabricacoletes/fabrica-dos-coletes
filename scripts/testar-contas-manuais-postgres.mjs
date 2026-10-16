import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import pg from 'pg';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.PGDATABASE,'homologacao_ci');assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool({max:5}),schema='ci_contas_'+randomUUID().replaceAll('-',''),q='"'+schema+'"';let created=false,auth=true,failCommit=false,passed=0,calls=0;
const scope=c=>c.query('SET LOCAL search_path TO '+q+',pg_catalog');
const db={async query(sql,args){calls++;const c=await pool.connect();try{await c.query('BEGIN');await scope(c);const r=await c.query(sql,args);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}},async connect(){calls++;const c=await pool.connect();return{async query(sql,args){if(sql==='BEGIN'){const r=await c.query(sql);await scope(c);return r}const r=await c.query(sql,args);if(sql==='COMMIT'&&failCommit){failCommit=false;throw Error('CI resposta perdida apos COMMIT')}return r},release(){c.release()}}}};
const compile=(file,deps)=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Request,Response,require:n=>{if(Object.hasOwn(deps,n))return deps[n];throw Error('Import inesperado '+n)}},{filename:file});return exports};
const actor=randomUUID(),ok=name=>{passed++;console.log('OK_CONTAS_MANUAIS:',name)};
try{
 await pool.query('CREATE SCHEMA '+q);created=true;
 await db.query('CREATE TABLE processos(id uuid PRIMARY KEY);CREATE TABLE vendedores(id uuid PRIMARY KEY);CREATE TABLE contas_pagar(id uuid PRIMARY KEY,valor numeric(12,2),status text);CREATE TABLE contas_receber(id uuid PRIMARY KEY,valor numeric(12,2),status text)');
 await db.query('INSERT INTO vendedores VALUES($1)',[actor]);
 const init=compile('lib/ensure-finance-schema.ts',{'@/lib/db':{db}});await init.ensureFinanceSchema();
 const migration=readFileSync('docs/migrations/20261016-contas-manuais-idempotencia.sql','utf8');await db.query(migration);await db.query(migration);
 const helper=compile('lib/financeiro-baixa-manual.ts',{'crypto':{createHash},'@/lib/db':{db},'@/lib/auth':{getSession:async()=>auth?{userId:actor}:null},'@/lib/ensure-finance-schema':init});
 for(const kind of ['pagar','receber']){
  const table=kind==='pagar'?'contas_pagar':'contas_receber',ledger=kind==='pagar'?'pagamentos_contas_pagar':'recebimentos_manuais',fk=kind==='pagar'?'conta_pagar_id':'conta_receber_id';
  const route=compile('app/api/financeiro/'+kind+'/[id]/pagamento/route.ts',{'@/lib/financeiro-baixa-manual':helper});
  const fixture=async()=>{const id=randomUUID();await db.query(`INSERT INTO ${table}(id,valor,status) VALUES($1,100,'PENDENTE')`,[id]);return id};
  const snapshot=async id=>({account:(await db.query(`SELECT * FROM ${table} WHERE id=$1`,[id])).rows[0],ledger:(await db.query(`SELECT * FROM ${ledger} WHERE ${fk}=$1 ORDER BY id`,[id])).rows});
  const send=async(id,key,valor)=>{const r=await route.POST(new Request('http://ci.invalid/baixa',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({valor,observacao:'QA_CONTAS_CI',solicitacao_id:key})}),{params:Promise.resolve({id})});return{status:r.status,body:await r.json()}};
  const id=await fixture(),key=randomUUID();auth=false;const beforeCalls=calls;assert.equal((await send(id,key,30)).status,401);assert.equal(calls,beforeCalls);auth=true;ok(kind+' sem sessao bloqueia sem SQL');
  assert.equal((await send(id,null,30)).status,400);ok(kind+' exige identificador');
  assert.equal((await send(id,randomUUID(),0.004)).status,400);ok(kind+' rejeita fracao inferior a centavo');
  assert.equal((await send(id,key,30)).status,200);let s=await snapshot(id);assert.equal(Number(s.account.valor_pago),30);assert.equal(s.ledger.length,1);ok(kind+' parcial e historico');
  const before=await snapshot(id);let r=await send(id,key,30);assert.equal(r.status,200);assert.equal(r.body.ja_registrado,true);assert.deepEqual(await snapshot(id),before);ok(kind+' reenvio sem duplicidade');
  assert.equal((await send(id,key,31)).status,400);assert.deepEqual(await snapshot(id),before);ok(kind+' mesma chave com dados diferentes bloqueia');
  assert.equal((await send(id,randomUUID(),70)).status,200);s=await snapshot(id);assert.equal(s.account.status,'PAGO');assert.equal(Number(s.account.valor_pago),100);assert.equal(s.ledger.length,2);ok(kind+' quitacao preserva dois registros');
  const full=await snapshot(id);assert.equal((await send(id,randomUUID(),1)).status,400);assert.deepEqual(await snapshot(id),full);ok(kind+' excesso bloqueado');
  const same=await fixture(),sameKey=randomUUID(),race=await Promise.all([send(same,sameKey,10),send(same,sameKey,10)]);assert.ok(race.every(x=>x.status===200));assert.equal(race.filter(x=>x.body.ja_registrado).length,1);s=await snapshot(same);assert.equal(s.ledger.length,1);assert.equal(Number(s.account.valor_pago),10);ok(kind+' concorrencia com mesma chave');
  const excess=await fixture(),excessRace=await Promise.all([send(excess,randomUUID(),60),send(excess,randomUUID(),60)]);assert.equal(excessRace.filter(x=>x.status===200).length,1);assert.equal(excessRace.filter(x=>x.status===400).length,1);s=await snapshot(excess);assert.equal(s.ledger.length,1);assert.equal(Number(s.account.valor_pago),60);ok(kind+' concorrencia nao excede saldo');
  const rollback=await fixture(),rollbackBefore=await snapshot(rollback);await db.query(`CREATE FUNCTION falhar_baixa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'CI falha de atualizacao'; END $$;CREATE TRIGGER ci_falha_baixa BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION falhar_baixa()`);
  assert.equal((await send(rollback,randomUUID(),15)).status,400);assert.deepEqual(await snapshot(rollback),rollbackBefore);await db.query(`DROP TRIGGER ci_falha_baixa ON ${table};DROP FUNCTION falhar_baixa()`);ok(kind+' falha apos insert reverte historico');
  const uncertain=await fixture(),uncertainKey=randomUUID();failCommit=true;r=await send(uncertain,uncertainKey,15);assert.equal(r.status,503);assert.equal(r.body.resultado_incerto,true);r=await send(uncertain,uncertainKey,15);assert.equal(r.status,200);assert.equal(r.body.ja_registrado,true);s=await snapshot(uncertain);assert.equal(s.ledger.length,1);assert.equal(Number(s.account.valor_pago),15);ok(kind+' resposta perdida apos COMMIT nao duplica no reenvio');
  assert.equal((await send(randomUUID(),randomUUID(),10)).status,400);ok(kind+' conta inexistente bloqueada');
  const divergent=await fixture();await db.query(`UPDATE ${table} SET valor_pago=5 WHERE id=$1`,[divergent]);const divergentBefore=await snapshot(divergent);assert.equal((await send(divergent,randomUUID(),10)).status,400);assert.deepEqual(await snapshot(divergent),divergentBefore);ok(kind+' divergencia do historico bloqueada');
 }
 console.log('CONTAS_MANUAIS_POSTGRES:',passed,'cenarios aprovados');
}finally{try{if(created){await pool.query('DROP SCHEMA '+q+' CASCADE');assert.equal((await pool.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0);console.log('CONTAS_MANUAIS_LIMPEZA: SUCCESS')}}finally{await pool.end()}}
