import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const cache={};
function load(path,names){
 let js=stripTypeScriptTypes(fs.readFileSync(path,'utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>'const {'+n+'}=require('+JSON.stringify(p)+');').replace(/export\s+/g,'');
 const out={};vm.runInNewContext(js+'\nObject.assign(exports,{'+names.join(',')+'});',{exports:out,require:p=>cache[p]||{},Date,Set,Map,console,process:{env:{}}});return out;
}
cache['@/lib/whatsapp-published-step-identity']={...load('lib/whatsapp-published-step-identity.ts',['respostaInformativaPublicada']),estruturaEtapaPublicada:()=>({})};
cache['@/lib/whatsapp-explicit-input']={categoriaCatalogoExplicita:()=>null};
cache['@/lib/whatsapp-customer-name']={nomeExplicitoNaMensagem:()=>null,apresentacaoNaBoasVindas:()=>null};
cache['@/lib/whatsapp-published-budget-data']=load('lib/whatsapp-published-budget-data.ts',['resumirDadosPublicados','perguntasPublicadas']);
cache['@/lib/whatsapp-published-response-plan']=load('lib/whatsapp-published-response-plan.ts',['planejarRespostaEstrita']);
const version='2026-10-23T19:00:00Z';
const fluxo={disponivel:true,problemas:[],publicado_em:version,nodes:[
 {id:'solicitar-dados-orcamento-pos-catalogo',type:'ai'}, {id:'resposta',type:'customer'},
 {id:'ler-contexto-orcamento',type:'collect'}, {id:'dados-orcamento-faltando',type:'condition'},
 {id:'confirmar-dados-orcamento',type:'ai',text:'Dados:\n{resumo_do_orcamento}\nPosso gerar?',choices:['Sim, pode gerar','Quero alterar']},
 {id:'perguntar-dados-faltantes',type:'ai',text:'{perguntas_dados_faltantes}'}],edges:[
 {from:'solicitar-dados-orcamento-pos-catalogo',to:'resposta'}, {from:'resposta',to:'ler-contexto-orcamento'},
 {from:'ler-contexto-orcamento',to:'dados-orcamento-faltando'},
 {from:'dados-orcamento-faltando',to:'confirmar-dados-orcamento',label:'Não'},
 {from:'dados-orcamento-faltando',to:'perguntar-dados-faltantes',label:'Sim'}]};
let state,memory,anchor,mode,window,changedVersion,reserved,sends,writes,pdfs;
const reset=()=>{state={bloco_atual:'solicitar-dados-orcamento-pos-catalogo',aguardando_cliente:true,versao_publicada_em:version,atualizado_em:'stamp'};memory={nome:'Sandro Rocha',processo_id:'quote',dados_coletados:{nome_cliente:'Sandro Rocha',itens_orcamento:[{categoria:'CAMISA',descricao:'Camiseta manga longa',modelo:'FACE_UNICA',quantidade:3,tamanhos:'1 M, 2 G'}],__coleta_publicada:{versao:version,fontes:['3 camisas']},__retomada_orcamento:{processo_id:'quote',versao:version,pendente:true}}};anchor='history-last';mode='IA';window=true;changedVersion=false;reserved=new Set();sends=[];writes=[];pdfs=0;};
reset();
async function query(sql,args){
 if(sql.includes('pg_try_advisory_lock'))return {rows:[{ok:true}]};
 if(sql.startsWith('SELECT EXISTS'))return {rows:[{existe:true}]};
 if(sql.startsWith('SELECT * FROM whatsapp_configuracao')||sql.startsWith('SELECT automacao_ativa'))return {rows:[{automacao_ativa:true,ia_24h:true,fluxo_ia_ativo:true}]};
 if(sql.startsWith('SELECT dados_coletados,nome,processo_id'))return {rows:[memory]};
 if(sql.startsWith('SELECT modo_atendimento'))return {rows:[{modo_atendimento:mode,aguardando_humano:false}]};
 if(sql.startsWith('SELECT publicado_em'))return {rows:[{publicado_em:changedVersion?'2026-10-24':version}]};
 if(sql.startsWith('SELECT criado_em'))return {rows:[{criado_em:new Date(Date.now()-(window?3600000:90000000)).toISOString()}]};
 if(sql.startsWith('SELECT id FROM whatsapp_thread_mensagens'))return {rows:[{id:sql.includes("direcao='ENTRADA'")?'in-audio':anchor}]};
 writes.push({sql,args});return {rows:[],rowCount:1};
}
cache['@/lib/db']={db:{query,connect:async()=>({query,release(){}})}};
cache['@/lib/whatsapp-flow-runtime']={obterFluxoPublicadoParaIA:async()=>fluxo};
cache['@/lib/whatsapp-flow-experimental-state']={lerEstadoFluxo:async()=>({...state}),estadoCompativelComPublicado:()=>true,salvarEstadoFluxoExperimental:async({estado})=>{state={...state,...estado};return true},reservarExecucaoFluxoExperimental:async(t,k)=>{if(reserved.has(k))return false;reserved.add(k);return true},concluirExecucaoFluxoExperimental:async()=>{},falharExecucaoFluxoExperimental:async()=>{}};
cache['@/lib/whatsapp-hours']={atendimentoHumanoDisponivel:()=>true};
cache['@/lib/meta-whatsapp']={enviarTextoWhatsapp:async(...a)=>{sends.push(a);return {messages:[{id:'meta-sent'}]}},metaWhatsappConfigured:()=>true};
cache['@/lib/whatsapp-published-budget-save']={salvarColetaPublicada:async(c,a)=>{memory.dados_coletados=a.dados}};
cache['@/lib/whatsapp-published-budget-pdf']={prepararOrcamentoPdfPublicado:async()=>{pdfs++;throw Error('PDF forbidden during activation')}};
cache['@/lib/whatsapp-published-budget-extract']={extrairDadosOrcamentoPublicado:async()=>{throw Error('Unexpected fresh extraction')}};
const {executarRespostaPublicada:execute}=load('lib/whatsapp-published-response.ts',['executarRespostaPublicada']);
const args={threadId:'thread',mensagemId:'in-audio',texto:'',waId:'test',retomadaVinculada:{historicoId:'history-last'}};
let checks=0;const ok=(v,n)=>{assert.ok(v,n);checks++};
let r=await execute(args);ok(r.enviada,'activation sends published next block without inbound text');ok(sends.length===1&&sends[0][1].includes('Sandro Rocha')&&sends[0][1].includes('manga longa'),'history summary');ok(state.bloco_atual==='confirmar-dados-orcamento','await real confirmation');ok(pdfs===0,'old yes never reused for PDF');ok(memory.dados_coletados.__retomada_orcamento.pendente===false,'consumed reconciliation');ok(writes.some(w=>w.sql.includes('INSERT INTO whatsapp_thread_mensagens')&&w.args[3].retomada_ia),'persisted activation provenance');
reset();reserved.add('retomada-orcamento:thread:history-last');r=await execute(args);ok(!r.enviada&&!sends.length,'durable duplicate guard');
for(const mutate of [()=>mode='AGUARDANDO',()=>window=false,()=>changedVersion=true,()=>anchor='new-message',()=>memory.dados_coletados.__retomada_orcamento.pendente=false,()=>memory.processo_id='other']){reset();mutate();r=await execute(args);ok(!r.enviada&&sends.length===0,'changed state/window/config stops send');}
reset();fluxo.edges.push({from:'ler-contexto-orcamento',to:'confirmar-dados-orcamento'});r=await execute(args);ok(!r.enviada&&!sends.length,'ambiguous graph blocked');fluxo.edges.pop();
// Activation orchestration never sends the audio/old yes as a fresh customer reply.
let continuation=0,age=3600000,preserved=false;
cache['@/lib/db'].db.query=async(sql)=>sql.startsWith('SELECT automacao_ativa')?{rows:[{automacao_ativa:true,ia_24h:true,fluxo_ia_ativo:true}]}:sql.startsWith('SELECT wa_id')?{rows:[{wa_id:'test',processo_id:'quote'}]}:{rows:[{id:'quote'}]};
cache['@/lib/whatsapp-budget-reconciliation-store']={reconciliarOrcamentoVinculado:async()=>({enviada:false,reconciliado:!preserved,retomada:preserved?null:{mensagemId:'in-audio',criadoEm:new Date(Date.now()-age).toISOString(),historicoId:'history-last'}})};
cache['@/lib/whatsapp-published-response']={executarRespostaPublicada:async a=>{continuation++;assert.equal(a.texto,'');assert.equal(a.retomadaVinculada.historicoId,'history-last');return {enviada:true}}};
const {retomarConversaIA:resume}=load('lib/whatsapp-resume.ts',['retomarConversaIA']);
r=await resume('thread');ok(r.enviada&&continuation===1,'ON automatically continues linked budget');age=90000000;r=await resume('thread');ok(!r.enviada&&continuation===1,'24 hour window respected');age=3600000;preserved=true;r=await resume('thread');ok(!r.enviada&&continuation===1,'sent quote/restart/confirmation preserved');
console.log(JSON.stringify({passed:checks,realCustomerMessages:0}));
