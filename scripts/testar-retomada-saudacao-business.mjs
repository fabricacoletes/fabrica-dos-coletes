import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const identity={};
vm.createContext(identity);
vm.runInContext(stripTypeScriptTypes(fs.readFileSync('lib/whatsapp-published-step-identity.ts','utf8')).replace(/export /g,''),identity);
const context={estruturaEtapaPublicada:identity.estruturaEtapaPublicada,estruturasEtapaEquivalentes:identity.estruturasEtapaEquivalentes};
vm.createContext(context);
vm.runInContext(stripTypeScriptTypes(fs.readFileSync('lib/whatsapp-resume-inference.ts','utf8')).replace(/import[^;]+;/g,'').replace(/export /g,''),context);
const version='2026-11-24T12:00:00Z';
const flow={disponivel:true,problemas:[],publicado_em:version,nodes:[{id:'start',type:'start'},{id:'entry',type:'customer'},{id:'collect',type:'ai',text:'Informe o produto e a quantidade.'}],edges:[{from:'start',to:'entry'}]};
const input={direcao:'ENTRADA',tipo:'TEXT',texto:'Quero 10 coletes'};
const published={direcao:'SAIDA',tipo:'TEXT',texto:flow.nodes[2].text,raw_json:{origem:'FLUXO_PUBLICADO_ESTRITO',bloco:'collect',publicado_em:version}};
const business=texto=>({direcao:'SAIDA',tipo:'TEXT',texto,raw_json:{origem:'WHATSAPP_BUSINESS_APP'}});
const states=[
 ['saved',{bloco_atual:'collect',aguardando_cliente:true,versao_publicada_em:version},published],
 ['metadata',{},published],
 ['literal',{}, {...published,raw_json:{}}]
];
let checks=0;
for(const [label,state,message] of states){
 for(const greeting of ['Olá','Bom dia','Seja bem vindo a fabrica dos coletes. Agradecemos seu contato. Por favor me diga seu nome, qual produto precisa e a quantidade.']){
  const r=context.inferirEtapaRetomada(flow,state,[message,input,business(greeting)],{});
  assert.equal(r.estado?.bloco_atual,'collect',label);
  assert.equal(r.pendente,true,label+': greeting must not consume customer input');
  checks++;
 }
 for(const reply of [published,{...business('Pedido recebido, vou conferir.'),enviado_por:'seller'},business('PIX: pague agora')]){
  const r=context.inferirEtapaRetomada(flow,state,[message,input,structuredClone(reply)],{});
  assert.ok(!r.pendente,label+': operational answer must not be replayed');
  checks++;
 }
 const r=context.inferirEtapaRetomada(flow,state,[input,message,business('Olá')],{});
 assert.equal(r.pendente,false,label+': greeting after actual answer must not cause duplicate');
 checks++;
}
console.log(JSON.stringify({checks,realMessages:0,productionWrites:0,result:'SUCCESS'}));

