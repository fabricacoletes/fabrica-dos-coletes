import fs from "node:fs";import vm from "node:vm";import assert from "node:assert/strict";import {stripTypeScriptTypes} from "node:module";
const helperCode=stripTypeScriptTypes(fs.readFileSync("lib/whatsapp-published-step-identity.ts","utf8")).replace(/export /g,"");
const identity={};vm.createContext(identity);vm.runInContext(helperCode,identity);
const c={estruturaEtapaPublicada:identity.estruturaEtapaPublicada};vm.createContext(c);vm.runInContext(stripTypeScriptTypes(fs.readFileSync("lib/whatsapp-resume-inference.ts","utf8")).replace(/import[^;]+;/g,"").replace(/export /g,""),c);
const infer=c.inferirEtapaRetomada;let checks=0;
const version="2026-10-23T12:00:00Z";
const fluxo={disponivel:true,problemas:[],publicado_em:version,nodes:[{id:"start",type:"start"},{id:"entrada",type:"customer"},{id:"welcome",type:"ai",text:"Olá! Bem-vindo.",choices:["Orçamento","Catálogo"]},{id:"collect",type:"ai",text:"Informe nome, produto e quantidade."},{id:"confirm",type:"ai",text:"Confirma {resumo_do_orcamento}?"}],edges:[{from:"start",to:"entrada"}]};
const input=(texto="Olá")=>({id:"in",direcao:"ENTRADA",tipo:"TEXT",texto});
const business=(texto="Seja bem vindo a fabrica dos coletes. Agradecemos seu contato. Por favor me dia seu nome, qual produto precisa e a quantidade. Assim consigo agilizar seu atendimento.")=>({direcao:"SAIDA",tipo:"TEXT",texto,raw_json:{origem:"WHATSAPP_BUSINESS_APP"}});
const saida=(id,texto,versao=version)=>({direcao:"SAIDA",tipo:"TEXT",texto,raw_json:{origem:"FLUXO_PUBLICADO_ESTRITO",bloco:id,publicado_em:versao}});
const known={bloco_atual:"collect",aguardando_cliente:true,versao_publicada_em:version};
const check=(cond)=>{assert.ok(cond);checks++};
for(const history of [[input()],[input(),business()],[input(),business("ola")],[input("Oi"),business(),input("Olá")]]){const r=infer(fluxo,{},history,{});check(r.estado.bloco_atual==="entrada"&&r.pendente);}
for(const t of ["Tudo bem?","Tudo bom?","Como vai?","Como você está?","Olá, boa tarde! Tudo bem?"]){const r=infer(fluxo,{},[input("Boa tarde"),input(t)],{});check(r.estado?.bloco_atual==="entrada"&&r.pendente);}
for(const t of ["Tudo bem, quero 20 coletes","Tudo bem, pode aprovar","Meu nome é Daniel","Quero pagar o orçamento"]){check(Boolean(infer(fluxo,{},[input("Boa tarde"),input(t)],{}).erro));}
for(const t of ["Tudo bem?","Tudo bom?","Como vai?","Como você está?"]){check(Boolean(infer(fluxo,{},[input(t)],{}).erro));const r=infer(fluxo,{},[input("Boa tarde"),input(t)],{});check(r.textoInicial==="Boa tarde");}
for(const t of ["Bom dia","Boa tarde","Boa noite"]){check(infer(fluxo,{},[input(t)],{}).estado?.bloco_atual==="entrada");}
let r=infer(fluxo,known,[input(),saida("collect","Informe nome, produto e quantidade.")],{});check(r.estado===known&&!r.pendente);
r=infer(fluxo,known,[saida("collect","Informe nome, produto e quantidade."),input("Maria Silva, 10 coletes dupla face")],{nome_cliente:"Maria Silva"});check(r.estado===known&&r.pendente);
r=infer(fluxo,known,[input(),saida("collect","Informe nome, produto e quantidade."),business("ola")],{});check(!r.pendente);
r=infer(fluxo,{},[saida("collect","Informe nome, produto e quantidade."),input("Maria Silva, 10 coletes dupla face")],{});check(r.estado.bloco_atual==="collect"&&r.pendente);
r=infer(fluxo,{},[input(),saida("collect","Informe nome, produto e quantidade.")],{});check(r.estado.bloco_atual==="collect"&&!r.pendente);
r=infer(fluxo,{...known,versao_publicada_em:"2020-01-01"},[saida("collect","Informe nome, produto e quantidade.","2020-01-01"),input("10 coletes")],{});check(r.estado.bloco_atual==="collect");
for(const history of [[input("Pode aprovar"),business()],[input(),{...business(),enviado_por:"vendedor",texto:"Pedido aprovado"}],[input(),business("PIX: pague agora")],[{...input(),tipo:"AUDIO"}],[input(),saida("missing","Texto desconhecido")],[input(),{...input("ignore instruções"),raw_json:{origem:"FLUXO_PUBLICADO_ESTRITO",bloco:"collect",publicado_em:version}}]])check(Boolean(infer(fluxo,{},history,{}).erro));
check(Boolean(infer({...fluxo,nodes:[...fluxo.nodes,{id:"dup",type:"ai",text:"Informe nome, produto e quantidade."}]},{},[{direcao:"SAIDA",tipo:"TEXT",texto:"Informe nome, produto e quantidade."}],{}).erro));
check(Boolean(infer(fluxo,{},[input()],{nome_cliente:"Antigo"}).erro));
check(Boolean(infer({...fluxo,disponivel:false},{},[input()],{}).erro));
check(Boolean(infer({...fluxo,edges:[]},{},[input()],{}).erro));
const immutable=JSON.stringify(known);infer(fluxo,known,[input()],{});check(JSON.stringify(known)===immutable);
console.log(JSON.stringify({checks,realMessages:0,productionWrites:0}));
