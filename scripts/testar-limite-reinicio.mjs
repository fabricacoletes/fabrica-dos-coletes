import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
let state={},calls=0;
const now=Date.now(),old=new Date(now-60000).toISOString(),reset=new Date(now-30000).toISOString(),fresh=new Date(now-10000).toISOString();
let incoming=old;
const mocks={
 '@/lib/whatsapp-flow-experimental-state':{lerEstadoFluxo:async()=>state},
 '@/lib/whatsapp-test-contacts':{contatoAutorizadoTesteIA:()=>true},
 '@/lib/db':{db:{query:async(sql)=>({rows:sql.startsWith('SELECT automacao')?[{automacao_ativa:true,ia_24h:true,fluxo_ia_ativo:true}]:sql.startsWith('SELECT wa_id')?[{wa_id:'fixture'}]:sql.startsWith('SELECT id,direcao')?[{id:'input',direcao:'ENTRADA',texto:'Olá',criado_em:incoming}]:[]})}},
 '@/lib/whatsapp-published-response':{executarRespostaPublicada:async args=>{calls++;assert.equal(args.retomarHistorico,true);return {enviada:true}}},
 '@/lib/whatsapp-orcamento-mensagem':{mensagemColetaDoFluxo:()=>null},
 '@/lib/meta-whatsapp':{metaWhatsappConfigured:()=>true}
};
let code=stripTypeScriptTypes(fs.readFileSync('lib/whatsapp-resume.ts','utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,names,path)=>'const {'+names+'}=require('+JSON.stringify(path)+');').replace(/export /g,'');
const context={require:p=>mocks[p],process:{env:{}},Date};vm.createContext(context);vm.runInContext(code,context);
state={bloco_atual:'entrada-com-outro-nome',reiniciado_em:reset,atualizado_em:fresh};
assert.equal((await context.retomarConversaIA('fixture')).enviada,false);assert.equal(calls,0);
incoming=reset;assert.equal((await context.retomarConversaIA('fixture')).enviada,false);
incoming=fresh;assert.equal((await context.retomarConversaIA('fixture')).enviada,true);
state={bloco_atual:'coleta',atualizado_em:fresh};incoming=old;
assert.equal((await context.retomarConversaIA('fixture')).enviada,true);
assert.equal(calls,2);
console.log('Reinício: mensagem antiga e simultânea bloqueadas; mensagem nova e retomada sem reinício preservadas. Sem envio real.');
