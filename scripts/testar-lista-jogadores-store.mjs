import fs from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire,stripTypeScriptTypes} from 'node:module';
const require=createRequire(import.meta.url);
const data=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(await fs.readFile('lib/whatsapp-player-list-data.ts','utf8'))).toString('base64'));
let mode='IA',processId=null,clientName='Cliente Teste',sqls=[],attachments=[],saved=null,writeCount=0;
const messages=[{id:'message',texto:'João - 7 - M',criado_em:'2026-10-24T18:00:00Z'}];
async function query(sql,args){sqls.push(sql);
 if(sql.includes('SELECT t.id,t.nome'))return {rows:[{id:'thread',nome:clientName,cliente_nome:clientName,processo_id:processId,modo_atendimento:mode,contexto:'2026-10-24T00:00:00Z',numero:'7001',fase:'ORCAMENTO',ativo:true}]};
 if(sql.startsWith('SELECT id,texto'))return {rows:messages};
 if(sql.startsWith('SELECT * FROM whatsapp_listas'))return {rows:saved?[saved]:[]};
 if(sql.startsWith('INSERT INTO whatsapp_listas')){saved={processo_id:args[2],jogadores:JSON.parse(args[3])};return {rows:[]};}
 if(sql.startsWith('SELECT * FROM processo_anexos'))return {rows:attachments};
 if(sql.startsWith('INSERT INTO processo_anexos')){attachments=[{processo_id:args[0],nome_arquivo:args[1],arquivo_path:args[2],assinatura_automatica:args[3]}];return {rows:[]};}
 return {rows:[],rowCount:0};
}
const mocks={
 '@/lib/db':{db:{query,connect:async()=>({query,release(){}})}},
 '@/lib/whatsapp-flow-experimental-state':{garantirEstadoFluxo:async()=>{}},
 '@/lib/whatsapp-player-list-data':data,
 '@/lib/whatsapp-player-list-xlsx':{nomeArquivoLista:(n,q)=>n+' - '+q+'.xlsx',gerarListaJogadoresXlsx:async()=>{writeCount++;return Buffer.from('isolated-test');}},
};
let js=stripTypeScriptTypes(await fs.readFile('lib/whatsapp-player-list.ts','utf8'));
js=js.replace(/import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?/g,(_,n,p)=>'const {'+n+'}=require('+JSON.stringify(p)+');').replace(/import\s+(\w+)\s+from\s+['"]([^'"]+)['"];?/g,(_,n,p)=>'const '+n+'=require('+JSON.stringify(p)+');').replace(/export\s+/g,'');
const out={};vm.runInNewContext(js+'\nObject.assign(exports,{capturarListaJogadores});',{exports:out,require:p=>mocks[p]||require(p),process:{env:{UPLOAD_DIR:'/tmp/roster-store-test'}},Buffer,Date,console});
const capture=out.capturarListaJogadores;
let checks=0;const ok=(v,n)=>{assert.ok(v,n);checks++;};
let r=await capture('thread','message');ok(r.capturada&&saved.jogadores.length===1&&!attachments.length,'draft before quote');
processId='quote';await capture('thread');ok(attachments.length===1&&writeCount===1&&attachments[0].nome_arquivo==='Cliente Teste - 7001.xlsx','link generated file to quote');
await capture('thread');ok(writeCount===1,'idempotent replay');
messages.push({id:'update',texto:'João tamanho XGG',criado_em:'2026-10-24T19:00:00Z'});await capture('thread','update');ok(writeCount===2&&attachments.length===1&&saved.jogadores[0].tamanho==='XGG','update one attachment');
mode='HUMANO';sqls=[];r=await capture('thread','update');ok(!r.capturada&&!sqls.some(s=>s.startsWith('INSERT')),'IA OFF respected');
ok(!sqls.some(s=>/^(UPDATE|INSERT INTO|DELETE FROM) (processos|processo_itens|whatsapp_thread_mensagens)/.test(s)),'no sales/history writes');
console.log(JSON.stringify({passed:checks,realMessages:0,db:'mock',files:'tmp'}));
