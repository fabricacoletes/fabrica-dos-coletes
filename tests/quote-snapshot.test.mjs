import test from 'node:test';
import assert from 'node:assert/strict';
import {readQuoteSnapshot} from '../lib/quote-snapshot.ts';
function setup(failure){const calls=[];const client={query:async sql=>{calls.push(sql);if(sql===failure)throw Error('SIMULADO');return {rows:[]}},release:()=>calls.push('RELEASE')};return {calls,client,pool:{connect:async()=>client}}}
test('leituras relacionadas usam mesma conexão entreBEGIN eCOMMIT',async()=>{const s=setup();const r=await readQuoteSnapshot(s.pool,async cx=>{assert.equal(cx,s.client);await cx.query('HEADER');await cx.query('ITEMS');return 9});assert.equal(r,9);assert.deepEqual(s.calls,['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',"SET LOCAL statement_timeout='10s'",'HEADER','ITEMS','COMMIT','RELEASE'])});
test('falha de leitura reverte e libera conexão',async()=>{const s=setup('ITEMS');await assert.rejects(readQuoteSnapshot(s.pool,async cx=>{await cx.query('HEADER');await cx.query('ITEMS')}));assert.deepEqual(s.calls.slice(-2),['ROLLBACK','RELEASE']);assert.ok(!s.calls.includes('COMMIT'))});
test('falha deCOMMIT libera conexão e preserva erro',async()=>{const s=setup('COMMIT');await assert.rejects(readQuoteSnapshot(s.pool,async()=>9));assert.deepEqual(s.calls.slice(-3),['COMMIT','ROLLBACK','RELEASE'])});
test('rollback falho descarta conexão e preserva erro original',async()=>{
 const original=new Error('LEITURA'),rollback=new Error('ROLLBACK');const released=[];
 const client={query:async sql=>{if(sql==='ROLLBACK')throw rollback;return {rows:[]}},release:value=>released.push(value)};
 await assert.rejects(readQuoteSnapshot({connect:async()=>client},async()=>{throw original}),error=>error===original);
 assert.deepEqual(released,[true]);
});
test('rollback bem sucedido permite reutilização da conexão',async()=>{
 const released=[];const client={query:async()=>({rows:[]}),release:value=>released.push(value)};
 await assert.rejects(readQuoteSnapshot({connect:async()=>client},async()=>{throw Error('FICTICIO')}));
 assert.deepEqual(released,[false]);
});
test('falha na aquisição não tenta liberar cliente inexistente',async()=>{
 const original=new Error('CONEXAO');let called=false;
 await assert.rejects(readQuoteSnapshot({connect:async()=>{throw original}},async()=>{called=true}),error=>error===original);
 assert.equal(called,false);
});
