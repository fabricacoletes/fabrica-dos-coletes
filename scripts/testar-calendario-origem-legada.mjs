import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
let pg;
if(process.env.CALENDAR_TEST_PGLITE==='1'){
 const {PGlite}=await import('@electric-sql/pglite');pg=new PGlite();
}else{
 assert.equal(process.env.PGDATABASE,'homologacao_ci','Use somente o banco isolado do CI.');
 const {default:postgres}=await import('pg');const client=new postgres.Client();await client.connect();
 await client.query('BEGIN');await client.query('CREATE SCHEMA calendar_legacy_test');await client.query('SET LOCAL search_path TO calendar_legacy_test');
 pg={query:(...args)=>client.query(...args),exec:sql=>client.query(sql),close:async()=>{await client.query('ROLLBACK');await client.end();}};
}
let reads=0,writes=0,authorized=true;
await pg.exec(`CREATE TABLE clientes(id text,nome text,equipe_empresa text,whatsapp text,telefone text,ativo boolean);
CREATE TABLE processos(id text,numero int,equipe_empresa text,fase text,status text,cliente_id text,forma_pagamento text,valor_total numeric,valor_pago numeric,reposicao boolean,prazo_dias_uteis int,ativo boolean);
CREATE TABLE processo_itens(processo_id text,quantidade int);
CREATE TABLE eventos_calendario(id text,titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,origem text,concluido boolean default false,ativo boolean default true,cliente_id text,processo_id text);`);
for(const [id,status,ativo] of [['open','DIGITACAO',true],['pickup','MATERIAL_EM_LOJA',true],['delivered','ENTREGUE',true],['cancelled','CANCELADA',true],['inactive','DIGITACAO',false]]){
 await pg.query("INSERT INTO processos(id,numero,fase,status,ativo) VALUES($1,3212,'VENDA',$2,$3)",[id,status,ativo]);
}
const fixtures=[
 ['legacy-unlinked',null,null,true],['legacy-linked',null,'open',true],
 ['manual-unlinked','MANUAL',null,true],['automatic','DIGITACAO_PEDIDO','open',true],
 ['pickup','DIGITACAO_PEDIDO','pickup',true],['delivered',null,'delivered',true],
 ['cancelled',null,'cancelled',true],['inactive','DIGITACAO_PEDIDO','inactive',true],
 ['deleted',null,null,false]
];
for(const [id,origem,processo,ativo] of fixtures)await pg.query("INSERT INTO eventos_calendario(id,titulo,tipo,data_inicio,origem,processo_id,ativo) VALUES($1,$1,'ENTREGA','2026-11-24T15:00:00Z',$2,$3,$4)",[id,origem,processo,ativo]);
const mocks={
 '@/lib/db':{db:{query:async(sql,args)=>{reads++;if(!/^\s*SELECT/i.test(sql))writes++;const r=await pg.query(sql,args);return {...r,rowCount:r.rows.length};}}},
 '@/lib/auth':{getSession:async()=>authorized?{userId:'fixture'}:null},
 '@/lib/calendar-event-save':{},'@/lib/material-em-loja-notification':{}
};
const exports={};
const js=ts.transpileModule(fs.readFileSync('app/api/calendario/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInNewContext(js,{exports,require:id=>{assert.ok(id in mocks,id);return mocks[id]},URL,Response,console});
const request=(query='inicio=2026-11-24T03:00:00Z&fim=2026-11-25T03:00:00Z')=>new Request('https://example.test/api/calendario?'+query);
let checks=0;
const response=await exports.GET(request());assert.equal(response.status,200);checks++;
const data=await response.json();
const ids=data.eventos.map(e=>e.id).sort();
assert.deepEqual(ids,['automatic','legacy-linked','legacy-unlinked','manual-unlinked']);checks++;
for(const id of ['pickup','delivered','cancelled','inactive','deleted']){assert.ok(!ids.includes(id),id);checks++;}
assert.deepEqual((await (await exports.GET(request('inicio=2026-11-25T03:00:00Z&fim=2026-11-26T03:00:00Z'))).json()).eventos,[]);checks++;
const before=reads;authorized=false;assert.equal((await exports.GET(request())).status,401);assert.equal(reads,before);checks++;
assert.equal(writes,0);checks++;
await pg.close();
console.log(JSON.stringify({checks,result:'SUCCESS',realMessages:0,productionWrites:0}));
