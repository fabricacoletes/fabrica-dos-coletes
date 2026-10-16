import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import pg from 'pg';
import {prepararEstoque,main} from './ambiente-isolado/preparar-estoque.mjs';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.PGDATABASE,'homologacao_ci');assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool();const c=await pool.connect();const schema='ci_stock_schema_'+randomUUID().replaceAll('-','');let passed=0;
const ok=name=>{passed++;console.log('OK_STOCK_SCHEMA:',name)};
try{
 await assert.rejects(()=>main({FDC_PREPARE_STOCK_SCHEMA:'1'}),/não autorizado/);ok('Ambiente incorreto bloqueado antes de conectar');
 await c.query('BEGIN');await c.query('CREATE SCHEMA "'+schema+'"');await c.query('SET LOCAL search_path TO "'+schema+'",pg_catalog');
 await c.query(`CREATE TABLE produtos(id uuid PRIMARY KEY,nome text);CREATE TABLE vendedores(id uuid PRIMARY KEY,nome text);CREATE TABLE fornecedores(id uuid PRIMARY KEY,nome text);CREATE TABLE processos(id uuid PRIMARY KEY,numero integer);CREATE TABLE pagamentos(id uuid PRIMARY KEY,valor numeric);CREATE TABLE eventos_calendario(id uuid PRIMARY KEY,titulo text);
 INSERT INTO produtos VALUES('00000000-0000-4000-8000-000000000001','QA_SCHEMA');INSERT INTO processos VALUES('00000000-0000-4000-8000-000000000002',3005);INSERT INTO pagamentos VALUES('00000000-0000-4000-8000-000000000003',60);`);
 let result=await prepararEstoque(c);assert.equal((await c.query("SELECT count(*)::int AS n FROM pg_attribute WHERE attrelid='eventos_calendario'::regclass AND attname IN ('criado_em','atualizado_em')")).rows[0].n,2);ok('Calendario preparado para inicio de producao');assert.deepEqual(result.created,['estoque','movimentacoes_estoque']);assert.equal(result.preserved,true);ok('Cria apenas estruturas ausentes e preserva dados');
 result=await prepararEstoque(c);assert.equal(result.created.length,0);ok('Reaplicacao idempotente');
 const exports={};vm.runInNewContext(ts.transpileModule(readFileSync('lib/estoque.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:()=>{throw Error('Import inesperado')}});const move=exports.movimentarEstoque;
 const args={produtoId:'00000000-0000-4000-8000-000000000001',tipo:'SAIDA_AUTOMATICA',quantidade:2,observacao:'QA_SCHEMA'};
 let moved=await move(c,args);assert.equal(moved.anterior,0);assert.equal(moved.atual,-2);assert.equal((await c.query('SELECT count(*)::int AS n FROM movimentacoes_estoque')).rows[0].n,1);ok('Primeira baixa de zero para negativo com historico');
 moved=await move(c,args);assert.equal(moved.atual,-4);ok('Baixa com saldo ja negativo');
 const snapshot=async()=>JSON.stringify((await c.query('SELECT to_jsonb(e) AS data FROM estoque e')).rows)+JSON.stringify((await c.query('SELECT to_jsonb(m) AS data FROM movimentacoes_estoque m ORDER BY id')).rows);
 const before=await snapshot();await prepararEstoque(c);assert.equal(await snapshot(),before);ok('Preparacao preserva saldos e movimentos existentes');
 await c.query('SAVEPOINT falha');await move(c,args);await c.query('ROLLBACK TO SAVEPOINT falha');assert.equal(await snapshot(),before);ok('Rollback preserva saldo e historico');
 await c.query("ALTER TABLE estoque ADD CHECK(quantidade_atual<=0)");
 await assert.rejects(()=>prepararEstoque(c),/Revisar CHECK/);ok('Restricao existente exige revisao');
 console.log('STOCK_SCHEMA_POSTGRES:',passed,'cenarios aprovados');
}finally{await c.query('ROLLBACK');assert.equal((await c.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0);console.log('STOCK_SCHEMA_LIMPEZA: SUCCESS');c.release();await pool.end()}
