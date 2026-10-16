import assert from "node:assert/strict";
import pg from "pg";
import ts from "typescript";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
assert.equal(process.env.CI,"true");assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(process.env.PGDATABASE,"homologacao_ci");
assert.ok(["localhost","127.0.0.1","postgres"].includes(process.env.PGHOST));
assert.equal(Number(process.env.PGPORT),5432);
const pool=new pg.Pool(),schema="ci_fluxo_"+randomUUID().replaceAll("-",""),q='"'+schema+'"';
let created=false;
try{
 await pool.query("CREATE SCHEMA "+q);created=true;
 const client=await pool.connect();
 try{
  await client.query("SET search_path TO "+q+",pg_catalog");
  await client.query("SET TIME ZONE 'UTC'");
  await client.query("CREATE TABLE processos(id uuid PRIMARY KEY,numero bigint,cliente_id uuid);CREATE TABLE clientes(id uuid PRIMARY KEY,nome text);CREATE TABLE fornecedores(id uuid PRIMARY KEY,nome_razao_social text);CREATE TABLE pagamentos(id uuid,processo_id uuid,criado_em timestamptz,valor numeric,forma text,observacao text);CREATE TABLE contas_receber(id uuid,cliente_id uuid,cliente_nome_manual text,descricao text);CREATE TABLE recebimentos_manuais(id uuid,conta_receber_id uuid,criado_em timestamptz,valor numeric,observacao text);CREATE TABLE contas_pagar(id uuid,fornecedor_id uuid,descricao text);CREATE TABLE pagamentos_contas_pagar(id uuid,conta_pagar_id uuid,criado_em timestamptz,valor numeric,observacao text);CREATE TABLE repasses_cartao(id uuid,processo_id uuid,data_repasse date,valor numeric,valor_bruto numeric,valor_liquido numeric,taxa numeric,modo_taxa text,observacao text)");
  const id=randomUUID();
  await client.query("INSERT INTO processos VALUES($1,3006,NULL)",[id]);
  await client.query("INSERT INTO repasses_cartao VALUES(gen_random_uuid(),$1,'2026-10-16',38,40,38,2,'LIQUIDO','CI')",[id]);
  await client.query("INSERT INTO repasses_cartao VALUES(gen_random_uuid(),$1,'2026-10-16',57,60,57,3,'SEPARAR','CI')",[id]);
  const exports={};
  vm.runInNewContext(ts.transpileModule(readFileSync("app/api/financeiro/fluxo-caixa/route.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Response,URL,require:n=>{
   if(n==="@/lib/db")return{db:{query:(sql,args)=>client.query(sql,args)}};
   if(n==="@/lib/auth")return{getSession:async()=>({userId:id})};
   if(n==="@/lib/ensure-finance-schema")return{ensureFinanceSchema:async()=>{}};
   throw Error(n);
  }});
  const get=async(a,b)=>{const params=new URLSearchParams({inicio:a,fim:b});return(await exports.GET(new Request("http://ci.invalid/?"+params))).json()};
  const d=await get("2026-10-16T00:00:00-03:00","2026-10-17T00:00:00-03:00");
  assert.equal(d.movimentos.length,3);assert.deepEqual(d.resumo,{entradas:98,saidas:3,saldo:95});console.log("OK_FLUXO: valores e taxa sem dupla contagem");
  assert.ok(d.movimentos.every(m=>m.data==="2026-10-16T03:00:00.000Z"));console.log("OK_FLUXO: data preservada na meia-noite de Sao Paulo");
  assert.equal((await get("2026-10-15T00:00:00-03:00","2026-10-16T00:00:00-03:00")).movimentos.length,0);console.log("OK_FLUXO: repasse nao entra no dia anterior");
  assert.equal((await get("2026-10-17T00:00:00-03:00","2026-10-18T00:00:00-03:00")).movimentos.length,0);console.log("OK_FLUXO: limite superior exclusivo");
  await client.query("SET TIME ZONE 'Pacific/Honolulu'");
  const other=await get("2026-10-16T00:00:00-03:00","2026-10-17T00:00:00-03:00");assert.deepEqual(other,d);console.log("OK_FLUXO: resultado independe do fuso do banco");
  console.log("FLUXO_POSTGRES: 5 cenarios aprovados");
 }finally{client.release()}
}finally{try{if(created){await pool.query("DROP SCHEMA "+q+" CASCADE");console.log("FLUXO_LIMPEZA: SUCCESS")}}finally{await pool.end()}}
