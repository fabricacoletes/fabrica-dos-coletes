import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();await db.exec(`CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,ativo boolean DEFAULT true,nao_lidas int,dados_coletados jsonb DEFAULT '{}');
 CREATE TABLE whatsapp_thread_mensagens(id uuid DEFAULT gen_random_uuid(),thread_id uuid,direcao text,tipo text DEFAULT 'TEXT',status text DEFAULT 'RECEBIDA',meta_message_id text,excluido_em timestamptz,criado_em timestamptz,raw_json jsonb DEFAULT '{}');`);
let clock=Date.now(),n=0;const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/whatsapp-unread.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true}).outputText,{exports,Promise,Date:{now:()=>clock},console:{info(){}},require:()=>({db})});
async function thread(manual=false){const id='11111111-1111-1111-1111-'+String(++n).padStart(12,'0');await db.query('INSERT INTO whatsapp_threads(id,nao_lidas,dados_coletados) VALUES($1,2,$2)',[id,manual?{__nao_lida_manual:true}:{}]);return id;}
async function msg(t,d,time,status='RECEBIDA',raw={},tipo='TEXT',meta='wamid.test'){await db.query('INSERT INTO whatsapp_thread_mensagens(thread_id,direcao,criado_em,status,raw_json,tipo,meta_message_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[t,d,time,status,raw,tipo,meta]);}
const base='2026-11-04T20:00:00Z',later='2026-11-04T20:00:10Z',latest='2026-11-04T20:00:20Z';
const ai=await thread(),seller=await thread(),echo=await thread(),newInput=await thread(),failed=await thread(),manual=await thread(true),reaction=await thread(),blocked=await thread(),noReply=await thread();
for(const t of [ai,seller,echo,newInput,failed,manual,reaction,blocked,noReply])await msg(t,'ENTRADA',base);
await msg(ai,'SAIDA',later,'ENTREGUE');await msg(seller,'SAIDA',later,'LIDA',{enviado_por:'vendedor'});
// Echo arrives in the database late but was sent before the newest customer text.
await msg(echo,'SAIDA',latest,'ENVIADA',{origem:'WHATSAPP_BUSINESS_APP',timestamp:String(Date.parse(later)/1000)});
await msg(echo,'ENTRADA',latest);
await msg(newInput,'SAIDA',later,'ENVIADA');await msg(newInput,'ENTRADA',latest);
await msg(failed,'SAIDA',later,'FALHA');await msg(manual,'SAIDA',later,'ENTREGUE');await msg(reaction,'SAIDA',later,'ENVIADA',{},'REACTION');await msg(blocked,'SAIDA',later,'ENVIADA',{},'TEXT',null);
assert.equal(await exports.reconciliarConversasRespondidas(),4);
const read=async id=>(await db.query('SELECT nao_lidas FROM whatsapp_threads WHERE id=$1',[id])).rows[0].nao_lidas;
for(const [id,count]of [[ai,0],[seller,0],[echo,1],[newInput,1],[failed,2],[manual,2],[reaction,2],[blocked,2],[noReply,2]])assert.equal(await read(id),count);
clock+=6000;assert.equal(await exports.reconciliarConversasRespondidas(),0);
const tie=await thread();await msg(tie,'ENTRADA',base);await msg(tie,'SAIDA','2026-11-04T20:00:10.500Z','ENVIADA');
await msg(tie,'ENTRADA','2026-11-04T20:00:10.900Z','RECEBIDA',{timestamp:String(Date.parse(later)/1000)});clock+=6000;
await exports.reconciliarConversasRespondidas();assert.equal(await read(tie),1);
// A fresh customer message after the correction must remain pending.
await msg(ai,'ENTRADA',latest);await db.query('UPDATE whatsapp_threads SET nao_lidas=1 WHERE id=$1',[ai]);clock+=6000;
await exports.reconciliarConversasRespondidas();assert.equal(await read(ai),1);
await db.close();console.log('OK: respostas de IA/vendedor/Business corrigem o acumulado; mensagens posteriores, falhas, reações, bloqueios e marcação manual permanecem pendentes.');
