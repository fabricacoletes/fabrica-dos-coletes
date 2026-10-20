import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
function load(path,mocks,names){
 let js=stripTypeScriptTypes(fs.readFileSync(path,'utf8'));
 js=js.replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>'const {'+n+'}=require('+JSON.stringify(p)+');').replace(/export\s+/g,'');
 const out={};vm.runInNewContext(js+'\nObject.assign(exports,{'+names.join(',')+'});',{exports:out,require:p=>{if(!(p in mocks))throw Error(p);return mocks[p]},process:{env:{}},Date,console});
 return out;
}
const pend=load('lib/whatsapp-orcamento-pendencias.ts',{},['camposPendentesOrcamento']);
const coleta=load('lib/whatsapp-orcamento-mensagem.ts',{'@/lib/whatsapp-orcamento-pendencias':pend},['mensagemColetaDoFluxo']);
const fluxo={disponivel:true,nodes:[
 {id:'solicitar-dados-orcamento-pos-catalogo',text:'Para preparar seu orçamento\n1️⃣ Nome do responsável\n2️⃣ Produto(s)\n3️⃣ Modelo (face única ou dupla face)\n4️⃣ Quantidade de cada produto\n5️⃣ Tamanhos (se souber)'},
 {id:'confirmar-dados-orcamento',text:'Perfeito! Vou considerar:\n{resumo_do_orcamento}\nPosso gerar seu orçamento?',choices:['Sim, pode gerar','Quero alterar']}
]};
const dados={nome_cliente:'Cliente Fictício',equipe_empresa:'Equipe Fictícia',itens_orcamento:[{descricao:'Colete',quantidade:10,modelo:'Dupla face'}]};
let flags,mode,last,history,queries,sends,reads,reserva,uncertain,changeAtRead,human,failAI;
function reset(){flags={automacao_ativa:true,ia_24h:true,fluxo_ia_ativo:true};mode='IA';last={id:'inbound',direcao:'ENTRADA',texto:'Pedido fictício completo',criado_em:new Date().toISOString()};history=[];queries=[];sends=0;reads=0;reserva=null;uncertain=false;changeAtRead=0;human=false;failAI=false;}
reset();
const query=async(sql,args)=>{
 queries.push(sql);
 if(sql.includes('pg_try_advisory_lock'))return {rows:[{ok:true}]};
 if(sql.startsWith('SELECT automacao'))return {rows:[flags]};
 if(sql.startsWith('SELECT id,wa_id'))return {rows:[{id:'thread',wa_id:'fixture',modo_atendimento:mode,aguardando_humano:human}]};
 if(sql.startsWith('SELECT modo_atendimento'))return {rows:[{modo_atendimento:mode,aguardando_humano:human}]};
 if(sql.includes("raw_json->>'origem'"))return {rowCount:history.length,rows:history};
 if(sql.startsWith('SELECT id,direcao'))return {rows:[last]};
 if(sql.startsWith('SELECT id FROM whatsapp_thread_mensagens')){
  reads++;return {rows:[{id:changeAtRead===reads?'new-message':(reserva||last.id)}]};
 }
 if(sql.startsWith('INSERT INTO whatsapp_thread_mensagens')){reserva='reservation';history.push({id:reserva});return {rows:[{id:reserva}]};}
 return {rows:[],rowCount:1};
};
const client={query,release(){}};
let ai={solicitou_orcamento:true,orcamento_confirmado:false,solicitou_reposicao:false,precisa_humano:false,dados_coletados:dados,resumo:'Resumo fictício'};
let inferenceOptions;
const api=load('lib/whatsapp-resume.ts',{
 '@/lib/db':{db:{query,connect:async()=>client}},
 '@/lib/whatsapp-ai':{processarMensagemIA:async(id,text,opts)=>{inferenceOptions=opts;return failAI?null:ai}},
 '@/lib/whatsapp-flow-runtime':{obterFluxoPublicadoParaIA:async()=>fluxo},
 '@/lib/whatsapp-orcamento-mensagem':coleta,
 '@/lib/meta-whatsapp':{metaWhatsappConfigured:()=>true,enviarTextoWhatsapp:async()=>{sends++;if(uncertain)throw Error('lost response');return {messages:[{id:'confirmed'}]}}}
},['textoRetomadaOrcamento','retomarConversaIA']);
let checks=0;const ok=(v,n)=>{assert.ok(v,n);checks++};
let text=api.textoRetomadaOrcamento(fluxo,dados);
ok(text.includes('10 × Colete')&&text.includes('Cliente Fictício')&&text.includes('Equipe Fictícia')&&text.includes('Posso gerar'),'complete history goes to confirmation');
ok(!text.includes('{resumo')&&!text.includes('Qual é seu nome'),'no placeholders or repeated name');
text=api.textoRetomadaOrcamento(fluxo,{nome_cliente:'Cliente',itens_orcamento:[{descricao:'Colete'}]});
ok(text.includes('Modelo')&&text.includes('Quantidade')&&!text.includes('1️⃣'),'only missing data');
ok(api.textoRetomadaOrcamento({disponivel:false,nodes:[]},dados)===null,'no unpublished response');
ok(api.textoRetomadaOrcamento(fluxo,{nome_cliente:'Cliente',produto:'Colete',modelo:'Dupla face',quantidade:10})===null,'never confirm an empty item list');
let r=await api.retomarConversaIA('thread');
ok(r.enviada&&sends===1,'one send after pending inbound');
ok(inferenceOptions.lerHistoricoCompleto===true,'full history requested');
ok(queries.findIndex(q=>q.startsWith('INSERT INTO whatsapp_thread_mensagens'))<queries.lastIndexOf('COMMIT'),'persist reservation before send');
ok(!queries.some(q=>/INSERT INTO (processos|pagamentos)|UPDATE (processos|clientes)/.test(q)),'no business or client changes');
// Repeated click sees the durable reservation and cannot send again.
reserva=null;r=await api.retomarConversaIA('thread');
ok(!r.enviada&&sends===1,'duplicate activation');
reset();flags.automacao_ativa=false;r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0,'global off');
reset();mode='AGUARDANDO';r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0,'conversation off');
reset();human=true;r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0,'human takeover');
reset();last.direcao='SAIDA';r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0,'already answered');
reset();last.criado_em='2020-01-01';r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0,'24 hour window');
reset();failAI=true;r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0,'inference failure');
reset();changeAtRead=1;r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0&&!reserva,'new message during inference');
reset();changeAtRead=2;r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0&&queries.some(q=>q.includes("status='CANCELADA'")),'new message before send');
reset();uncertain=true;r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===1&&queries.some(q=>q.includes("status='REVISAR'")),'uncertain send persists review');
reserva=null;uncertain=false;r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===1,'uncertain send never retried');
reset();ai={...ai,orcamento_confirmado:true};r=await api.retomarConversaIA('thread');ok(!r.enviada&&sends===0,'old authorization not replayed');
console.log(JSON.stringify({passed:checks,messagesToRealContacts:0,database:'mock'}));
