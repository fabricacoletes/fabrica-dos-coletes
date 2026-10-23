import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';
function load(file,mocks,names){
 const js=stripTypeScriptTypes(fs.readFileSync(file,'utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,names)=>'const {'+names+'}=mocks;').replace(/export /g,'');
 const ctx={mocks,console,Date,process:{env:{OPENAI_API_KEY:'fixture',OPENAI_MODEL:'fixture'}},Buffer};vm.createContext(ctx);vm.runInContext(js,ctx);
 return Object.fromEntries(names.map(n=>[n,ctx[n]]));
}
const pure=load('lib/whatsapp-published-response-plan.ts',{respostaInformativaPublicada:()=>null,categoriaCatalogoExplicita:()=>null,perguntasPublicadas:()=>''},['planejarRespostaEstrita']);
const state={bloco_atual:'primeira-mensagem',aguardando_cliente:true};
const flow={disponivel:true,problemas:[],publicado_em:'2026-10-23',nodes:[
 {id:'primeira-mensagem',type:'customer',choices:[],examples:['Oi','Quero fazer um orçamento','Falar com atendente']},
 {id:'welcome',type:'ai',text:'Olá publicado'},
 {id:'ler-contexto-orcamento',type:'collect'},
 {id:'confirmar-dados-orcamento',type:'ai',text:'Confirma {resumo_do_orcamento}?',choices:['Sim, pode gerar']},
 {id:'human',type:'human'}
],edges:[
 {id:'hello',from:'primeira-mensagem',to:'welcome',label:'Oi'},
 {id:'budget',from:'primeira-mensagem',to:'ler-contexto-orcamento',label:'Quero fazer um orçamento'},
 {id:'person',from:'primeira-mensagem',to:'human',label:'Falar com atendente'},
 {id:'collect',from:'ler-contexto-orcamento',to:'confirmar-dados-orcamento'}
]};
const original='Meu nome é Tainá Lopes. Quero um orçamento de 20 coletes dupla face, todos tamanho M.';
let confidence='ALTA',edge='budget',reserved=0,extracted=[],interpreted=0;
const mocks={
 ...pure,estruturaEtapaPublicada:()=>'',nomeExplicitoNaMensagem:()=>null,inferirEtapaRetomada:()=>{throw Error('unexpected history inference')},
 definirEtiquetaEtapaWhatsapp:()=>{},consultarOpenAiMedido:async()=>{interpreted++;return {response:{ok:true},data:{output_text:JSON.stringify({edge_id:edge,confianca:confidence})}}},
 extrairDadosOrcamentoPublicado:async sources=>{extracted=sources;return {completo:true,dados:{nome_cliente:'Tainá Lopes',itens_orcamento:[{descricao:'Colete',quantidade:20,modelo:'DUPLA_FACE',tamanhos:'M'}]},resumo:'Tainá Lopes; 20 coletes dupla face; M'}},
 salvarColetaPublicada:()=>{},prepararOrcamentoPdfPublicado:()=>{},enviarPdfOrcamentoConfirmado:()=>{},
 obterFluxoPublicadoParaIA:async()=>flow,lerEstadoFluxo:async()=>state,estadoCompativelComPublicado:()=>true,salvarEstadoFluxoExperimental:()=>{},
 reservarExecucaoFluxoExperimental:async()=>{reserved++;return false},concluirExecucaoFluxoExperimental:()=>{},falharExecucaoFluxoExperimental:()=>{},
 enviarTextoWhatsapp:()=>{throw Error('no real sends allowed')},enviarCatalogos:()=>{},marcarEtiquetaHumanizadaWhatsapp:()=>{},atendimentoHumanoDisponivel:()=>true
};
const query=async sql=>({rows:sql.includes('pg_try_advisory_lock')?[{ok:true}]:sql.includes('SELECT EXISTS')?[{existe:false}]:sql.includes('SELECT texto FROM')?[{texto:original}]:sql.includes('SELECT dados_coletados,nome')?[{dados_coletados:{},nome:'Tai'}]:[]});
mocks.db={query,connect:async()=>({query,release(){}})};
const api=load('lib/whatsapp-published-response.ts',mocks,['executarRespostaPublicada']);
const args={threadId:'fixture',mensagemId:'fixture',waId:'fixture',texto:original};
await api.executarRespostaPublicada(args);assert.equal(interpreted,1);assert.equal(reserved,1);assert.ok(extracted.includes(original));
confidence='BAIXA';await api.executarRespostaPublicada(args);assert.equal(reserved,1);
confidence='ALTA';edge='nonexistent';await api.executarRespostaPublicada(args);assert.equal(reserved,1);
// Explicit budget confirmation is never delegated to interpretation.
state.bloco_atual='confirmar-dados-orcamento';const previous=interpreted;
await api.executarRespostaPublicada({...args,texto:'talvez'});assert.equal(interpreted,previous);assert.equal(reserved,1);
console.log('Entrada de Tai interpretada por saída publicada, coleta preservada; baixa confiança, ID inexistente e confirmação ambígua bloqueados. Sem mensagens reais.');
