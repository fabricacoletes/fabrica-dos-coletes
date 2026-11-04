import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec(`CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,nao_lidas integer,dados_coletados jsonb DEFAULT '{}');
 CREATE TABLE whatsapp_thread_mensagens(id uuid PRIMARY KEY,thread_id uuid,direcao text,excluido_em timestamptz,criado_em timestamptz);`);
const thread='11111111-1111-1111-1111-111111111111',old='22222222-2222-2222-2222-222222222222',fresh='33333333-3333-3333-3333-333333333333';
await db.query('INSERT INTO whatsapp_threads(id,nao_lidas) VALUES($1,1)',[thread]);
await db.query("INSERT INTO whatsapp_thread_mensagens VALUES($1,$2,'ENTRADA',NULL,'2026-10-30T12:00:00Z')",[old,thread]);
const source=ts.transpileModule(fs.readFileSync('lib/whatsapp-unread.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const exports={};vm.runInNewContext(source,{exports,Date,require:id=>{assert.equal(id,'@/lib/db');return {db};}});
let checks=0;
assert.equal(await exports.ultimaEntradaParaLeitura(thread),old);checks++;
assert.equal(await exports.marcarConversaLidaAte(thread,old),0);checks++;
assert.equal((await db.query('SELECT nao_lidas FROM whatsapp_threads WHERE id=$1',[thread])).rows[0].nao_lidas,0);checks++;
// Cliente escreve enquanto o vendedor está enviando sua resposta.
await db.query("INSERT INTO whatsapp_thread_mensagens VALUES($1,$2,'ENTRADA',NULL,'2026-10-30T12:00:01Z')",[fresh,thread]);
await db.query('UPDATE whatsapp_threads SET nao_lidas=1 WHERE id=$1',[thread]);
assert.equal(await exports.marcarConversaLidaAte(thread,old),1);checks++;
// Outra vendedora já leu a entrada nova: uma requisição antiga não a torna não lida outra vez.
assert.equal(await exports.marcarConversaLidaAte(thread,fresh),0);checks++;
assert.equal(await exports.marcarConversaLidaAte(thread,old),0);checks++;
await db.query('UPDATE whatsapp_threads SET nao_lidas=1 WHERE id=$1',[thread]);
assert.equal(await exports.marcarConversaLidaAte(thread,null),1);checks++;
await db.query('UPDATE whatsapp_thread_mensagens SET excluido_em=now() WHERE id=$1',[fresh]);
assert.equal(await exports.marcarConversaLidaAte(thread,old),0);checks++;
await db.query('UPDATE whatsapp_thread_mensagens SET excluido_em=NULL WHERE id=$1',[fresh]);
await db.query('UPDATE whatsapp_threads SET nao_lidas=2 WHERE id=$1',[thread]);
assert.equal(await exports.marcarConversaLidaPorRespostaExterna(thread,Date.parse('2026-10-30T12:00:00.500Z')/1000),1);checks++;
assert.equal(await exports.marcarConversaLidaPorRespostaExterna(thread,Date.parse('2026-10-30T12:00:02Z')/1000),0);checks++;
assert.equal(await exports.marcarConversaLidaPorRespostaExterna(thread,Date.parse('2026-10-30T12:00:00.500Z')/1000),0);checks++;
for(const invalid of [null,'bad',0,Date.now()/1000+600]){assert.equal(await exports.marcarConversaLidaPorRespostaExterna(thread,invalid),null);checks++;}
await db.close();console.log(JSON.stringify({checks,messagesSent:0,productionWrites:0}));
