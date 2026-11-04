import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();await db.exec(`CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,wa_id text,ativo boolean DEFAULT true,nao_lidas int,dados_coletados jsonb DEFAULT '{}');CREATE TABLE whatsapp_thread_mensagens(id uuid DEFAULT gen_random_uuid(),thread_id uuid,direcao text,excluido_em timestamptz,criado_em timestamptz,raw_json jsonb);`);
const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/whatsapp-external-read-sync.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,Date,Map,process:{env:{}},require:()=>({db})});
let checks=0,n=0;const at=Math.floor(Date.now()/1000)-60;
async function add(phone,manual=false){const id='11111111-1111-1111-1111-'+String(++n).padStart(12,'0');await db.query('INSERT INTO whatsapp_threads(id,wa_id,nao_lidas,dados_coletados) VALUES($1,$2,2,$3)',[id,phone,manual?{__nao_lida_manual:true}:{}]);await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,direcao,criado_em,raw_json) VALUES($1,'ENTRADA',now(),$2)",[id,{timestamp:String(at-10)}]);return id;}
const cleared=await add('557182729156'),pending=await add('557183474004'),unknown=await add('5571992118599'),manual=await add('557188888888',true),newer=await add('557177777777'),ambiguous=await add('557166666666');
await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,direcao,criado_em,raw_json) VALUES($1,'ENTRADA',now(),$2)",[newer,{timestamp:String(at+1)}]);
const snapshot={ok:true,observado_em:new Date().toISOString(),chats:[{phone:'5571982729156',unread:0,lastActivity:at},{phone:'5571983474004',unread:1,lastActivity:at},{phone:'5571988888888',unread:0,lastActivity:at},{phone:'5571977777777',unread:0,lastActivity:at},{phone:'5571966666666',unread:0,lastActivity:at},{phone:'557166666666',unread:1,lastActivity:at}]};
const result=await exports.aplicarLeiturasExternas(snapshot);assert.equal(result.corrigidas,2);checks++;
const read=async id=>(await db.query('SELECT nao_lidas FROM whatsapp_threads WHERE id=$1',[id])).rows[0].nao_lidas;
for(const [id,expected]of [[cleared,0],[pending,2],[unknown,2],[manual,2],[newer,1],[ambiguous,2]]){assert.equal(await read(id),expected);checks++;}
assert.equal((await exports.aplicarLeiturasExternas(snapshot)).corrigidas,0);checks++;
await db.query('UPDATE whatsapp_threads SET nao_lidas=1 WHERE id=$1',[cleared]);
assert.equal((await exports.aplicarLeiturasExternas({...snapshot,observado_em:new Date(Date.now()-60000).toISOString()})).corrigidas,0);checks++;
assert.equal(await read(cleared),1);checks++;
for(const p of ['lib/whatsapp-unread.ts','app/api/whatsapp/conversas/route.ts','app/api/whatsapp/conversas/[id]/route.ts']){const r=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});assert.equal(r.diagnostics.length,0);}
await db.close();console.log({checks,messagesSent:0,productionWrites:0});
