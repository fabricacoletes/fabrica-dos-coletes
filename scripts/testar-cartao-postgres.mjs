import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import pg from 'pg';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.PGDATABASE,'homologacao_ci');assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool({max:5}),schema='ci_cartao_'+randomUUID().replaceAll('-',''),q='"'+schema+'"';let created=false,auth=true,passed=0,calls=0;
const scope=c=>c.query('SET LOCAL search_path TO '+q+',pg_catalog');
const db={async query(sql,args){calls++;const c=await pool.connect();try{await c.query('BEGIN');await scope(c);const r=await c.query(sql,args);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}},async connect(){calls++;const c=await pool.connect();return{async query(sql,args){const r=await c.query(sql,args);if(sql==='BEGIN')await scope(c);return r},release(){c.release()}}}};
const compile=(file,deps)=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Request,Response,require:n=>{if(Object.hasOwn(deps,n))return deps[n];throw Error('Import inesperado '+n)}},{filename:file});return exports};
const ok=name=>{passed++;console.log('OK_CARTAO:',name)};
try{
 await pool.query('CREATE SCHEMA '+q);created=true;
 await db.query("CREATE TABLE processos(id uuid PRIMARY KEY,valor_total numeric(12,2),fase text DEFAULT 'VENDA',forma_pagamento text DEFAULT 'CARTAO',ativo boolean DEFAULT true,status text DEFAULT 'PREPARACAO');CREATE TABLE repasses_cartao(id uuid DEFAULT gen_random_uuid(),processo_id uuid REFERENCES processos(id),valor numeric(12,2),valor_bruto numeric(12,2),valor_liquido numeric(12,2),taxa numeric(12,2),modo_taxa text,data_repasse date,observacao text,registrado_por uuid)");
 const dates=compile('lib/data-calendario.ts',{});
 const route=compile('app/api/financeiro/cartao/route.ts',{'@/lib/db':{db},'@/lib/auth':{getSession:async()=>auth?{userId:randomUUID()}:null},'@/lib/ensure-finance-schema':{ensureFinanceSchema:async()=>{}},'@/lib/data-calendario':dates});
 const fixture=async()=>{const id=randomUUID();await db.query('INSERT INTO processos(id,valor_total) VALUES($1,100)',[id]);return id};
 const snap=async id=>(await db.query('SELECT * FROM repasses_cartao WHERE processo_id=$1 ORDER BY id',[id])).rows;
 const send=async(id,extra={})=>{const r=await route.POST(new Request('http://ci.invalid/cartao',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({processo_id:id,modo_taxa:'LIQUIDO',valor_bruto:40,valor_liquido:38,data_repasse:'2026-10-16',observacao:'QA_CARTAO_CI',...extra})}));return{status:r.status,body:await r.json()}};
 const id=await fixture();auth=false;const beforeCalls=calls;assert.equal((await send(id)).status,401);assert.equal(calls,beforeCalls);auth=true;ok('sem sessao sem SQL');
 for(const [label,extra] of [['data inexistente',{data_repasse:'2026-02-30'}],['timestamp em campo de data',{data_repasse:'2026-10-16T12:00:00Z'}],['bruto fracao de centavo',{valor_bruto:1.001,valor_liquido:1}],['liquido fracao de centavo',{valor_liquido:1.001}],['taxa fracao de centavo',{modo_taxa:'SEPARAR',taxa:0.001}],['taxa igual bruto',{modo_taxa:'SEPARAR',taxa:40}],['liquido maior bruto',{valor_liquido:41}],['modo invalido',{modo_taxa:'API'}]]){
  assert.equal((await send(id,extra)).status,400);assert.equal((await snap(id)).length,0);ok(label);
 }
 for(const [label,column,value] of [['venda cancelada','status','CANCELADA'],['venda inativa','ativo',false],['orcamento','fase','ORCAMENTO'],['venda PIX','forma_pagamento','PIX']]){
  const x=await fixture();await db.query('UPDATE processos SET '+column+'=$2 WHERE id=$1',[x,value]);assert.equal((await send(x)).status,400);assert.equal((await snap(x)).length,0);ok(label+' bloqueia sem historico');
 }
 assert.equal((await send(id)).status,200);let s=await snap(id);assert.equal(s.length,1);assert.equal(Number(s[0].valor_bruto),40);assert.equal(Number(s[0].valor_liquido),38);assert.equal(Number(s[0].taxa),2);ok('liquido registra bruto taxa e liquido');
 assert.equal((await send(id,{modo_taxa:'SEPARAR',valor_bruto:60,taxa:3})).status,200);s=await snap(id);assert.equal(s.length,2);assert.equal(s.reduce((a,r)=>a+Number(r.valor_bruto),0),100);assert.equal(s.reduce((a,r)=>a+Number(r.valor_liquido),0),95);ok('taxa separada e quitacao');
 const full=await snap(id);assert.equal((await send(id,{valor_bruto:1,valor_liquido:1})).status,400);assert.deepEqual(await snap(id),full);ok('excesso nao altera historico');
 const race=await fixture();const results=await Promise.all([send(race,{valor_bruto:60,valor_liquido:60}),send(race,{valor_bruto:60,valor_liquido:60})]);assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.status===400).length,1);assert.equal((await snap(race)).length,1);ok('concorrencia serializa saldo');
 const divergent=await fixture();await db.query('INSERT INTO repasses_cartao(processo_id,valor,valor_bruto) VALUES($1,110,110)',[divergent]);const before=await snap(divergent);assert.equal((await send(divergent)).status,400);assert.deepEqual(await snap(divergent),before);ok('historico acima do total bloqueia');
 const broken=await fixture();await db.query("CREATE FUNCTION falha_repasse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'CI falha'; END $$;CREATE TRIGGER ci_falha BEFORE INSERT ON repasses_cartao FOR EACH ROW EXECUTE FUNCTION falha_repasse()");assert.equal((await send(broken)).status,400);assert.equal((await snap(broken)).length,0);ok('falha de insert nao grava');
 console.log('CARTAO_POSTGRES:',passed,'cenarios aprovados');
}finally{try{if(created){await pool.query('DROP SCHEMA '+q+' CASCADE');assert.equal((await pool.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0);console.log('CARTAO_LIMPEZA: SUCCESS')}}finally{await pool.end()}}
