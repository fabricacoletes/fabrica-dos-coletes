import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import pg from 'pg';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PGDATABASE,'homologacao_ci');assert.ok(['localhost','127.0.0.1','postgres'].includes(process.env.PGHOST));assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool({host:process.env.PGHOST,port:5432,user:process.env.PGUSER,password:process.env.PGPASSWORD,database:'homologacao_ci',max:2});
const schema='ci_catalogo_'+randomUUID().replaceAll('-',''),quoted='"'+schema+'"';let created=false;
const db={async query(sql,args){const c=await pool.connect();try{await c.query('BEGIN');await c.query(`SET LOCAL search_path TO ${quoted},pg_catalog`);await c.query("SET LOCAL statement_timeout='10s'");const r=await c.query(sql,args);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}},
async connect(){const c=await pool.connect();return{async query(sql,args){if(sql.trim()==='BEGIN'){await c.query('BEGIN');return c.query(`SET LOCAL search_path TO ${quoted},pg_catalog`)}return c.query(sql,args)},release(){c.release()}}}};
const compile=(file,deps)=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,URL,Response,require:n=>{if(Object.hasOwn(deps,n))return deps[n];throw Error('Dependência não prevista '+n)}},{filename:file});return exports};
try{
await pool.query(`CREATE SCHEMA ${quoted}`);created=true;
await db.query(`CREATE TABLE produtos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),codigo text UNIQUE,nome text,preco numeric(12,2),ativo boolean,tipo text,tecido text,publico text,manga text,tamanho text,unidade text,ncm text,cfop_padrao text,cst_csosn text,dados_fiscais jsonb,atualizado_em timestamptz);
CREATE TABLE processo_itens(id uuid PRIMARY KEY,produto_id uuid REFERENCES produtos(id));
CREATE TABLE movimentacoes_estoque(id uuid PRIMARY KEY,produto_id uuid REFERENCES produtos(id));
INSERT INTO produtos(id,codigo,nome,preco,ativo) VALUES('00000000-0000-4000-8000-000000000001','9986','QA_CATALOGO_CLIENTE_EXISTENTE',123.45,true);
INSERT INTO processo_itens VALUES('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001');`);
const snapshot=async()=>({produtos:(await db.query('SELECT to_jsonb(p) AS data FROM produtos p ORDER BY id')).rows,itens:(await db.query('SELECT * FROM processo_itens ORDER BY id')).rows});
const before=await snapshot();
const deps={'@/lib/db':{db}};
const automation=compile('lib/ensure-produto-automacoes-schema.ts',deps);
const migration=compile('lib/migrate-product-catalog-20261005.ts',deps);
const {GET}=compile('app/api/produtos/route.ts',{'@/lib/db':{db},'@/lib/ensure-produto-automacoes-schema':automation,'@/lib/migrate-product-catalog-20261005':migration});
for(let i=0;i<2;i++){const r=await GET(new Request('http://ci.invalid/api/produtos'));assert.equal(r.status,200);const body=await r.json();assert.equal(body.produtos.length,1);assert.equal(body.produtos[0].codigo,'9986');assert.equal(body.produtos[0].nome,'QA_CATALOGO_CLIENTE_EXISTENTE');assert.equal(Number(body.produtos[0].preco),123.45);assert.deepEqual(await snapshot(),before);}
assert.equal((await db.query("SELECT to_regclass('catalogo_migracoes') AS tabela")).rows[0].tabela,null);
console.log('CATALOGO_GET_POSTGRES: SUCCESS - duas leituras preservam produto, preco, atividade e vinculo; migracao de substituicao nao executada');
}finally{try{if(created){await pool.query(`DROP SCHEMA ${quoted} CASCADE`);assert.equal((await pool.query('SELECT oid FROM pg_namespace WHERE nspname=$1',[schema])).rows.length,0);console.log('CATALOGO_GET_LIMPEZA: SUCCESS')}}finally{await pool.end()}}
