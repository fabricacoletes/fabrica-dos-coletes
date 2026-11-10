const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),ts=require('typescript');
const version='2026-11-09T10:00:00.000Z',inicio='2026-11-09T17:23:00.000Z';
const text='Quero um orçamento',request='Para preparar seu orçamento, informe nome, produto e quantidade.';
const flow={disponivel:true,problemas:[],publicado_em:version,nodes:[{id:'boas-vindas',type:'ai',text:'Produtos',choices:['Outros produtos']},{id:'outros-produtos',type:'ai',text:'Escolha',choices:['Catálogo completo']},{id:'pos-catalogo',type:'ai',text:'Como deseja continuar?',choices:[text]},{id:'solicitar-dados-orcamento-pos-catalogo',type:'ai',text:request},{id:'cliente-responde-dados-orcamento-inicial',type:'customer'},{id:'ler-contexto-orcamento',type:'collect'},{id:'dados-orcamento-faltando',type:'condition'},{id:'perguntar-dados-faltantes',type:'ai',text:'{perguntas_dados_faltantes}'},{id:'confirmar-dados-orcamento',type:'ai',text:'{resumo_do_orcamento}'}],edges:[{from:'pos-catalogo',to:'solicitar-dados-orcamento-pos-catalogo',sourceHandle:text},{from:'solicitar-dados-orcamento-pos-catalogo',to:'cliente-responde-dados-orcamento-inicial',sourceHandle:'__default'},{from:'cliente-responde-dados-orcamento-inicial',to:'ler-contexto-orcamento',sourceHandle:'__default'},{from:'ler-contexto-orcamento',to:'dados-orcamento-faltando',sourceHandle:'__default'},{from:'dados-orcamento-faltando',to:'perguntar-dados-faltantes',sourceHandle:'Sim'},{from:'dados-orcamento-faltando',to:'confirmar-dados-orcamento',sourceHandle:'Não'}]};
flow.edges.forEach((e,i)=>e.id='e'+i);
let tooLong=false;
let state={bloco_atual:'pos-catalogo',aguardando_cliente:true,atualizado_em:'unchanged',versao_publicada_em:version},sent=[],saved=[];
const memory={nome_cliente:'Vinícius Lopes',equipe_empresa:'Baba do Vieira',arquivo_pendente:'keep',itens_orcamento:[{descricao:'Coletes',tamanhos:'',categoria:'COLETE',quantidade:15,modelo:'DUPLA_FACE'}],__coleta_publicada:{versao:version,fontes:['Quero 15 coletes dupla face']},__revisao_orcamento:{processo_id:'old'}};
const rows=['Gostaria de conhecer o catálogo de produtos.','Outros produtos','Catálogo completo',text].map((texto,i)=>({id:String(i),direcao:'ENTRADA',tipo:'TEXT',texto,raw_json:{}})).reverse();
const db={connect:async()=>({query:(s,a)=>db.query(s,a),release(){}}),query:async(s,a)=>{
 if(s.includes('advisory'))return {rows:[{ok:true}]};
 if(s.includes('AS inicio'))return {rows:[{inicio}]};
 if(s.includes('ORDER BY criado_em DESC,id DESC LIMIT 61')){assert.equal(a[1],inicio);return {rows:tooLong?Array(61).fill(rows[0]):rows};}
 if(s.startsWith('SELECT dados_coletados,nome,processo_id'))return {rows:[{dados_coletados:memory,nome:'Vinícius'}]};
 if(s.includes('SELECT EXISTS'))return {rows:[{existe:true}]};
 if(s.includes('SELECT * FROM whatsapp_configuracao'))return {rows:[{}]};
 if(s.includes('SELECT modo_atendimento'))return {rows:[{modo_atendimento:'IA'}]};
 if(s.includes('SELECT publicado_em'))return {rows:[{publicado_em:version}]};
 if(s.includes('SELECT automacao_ativa'))return {rows:[{automacao_ativa:true,ia_24h:true,fluxo_ia_ativo:true}]};
 if(s.startsWith('SELECT id FROM whatsapp_thread_mensagens'))return {rows:[{id:'3'}]};
 return {rows:[],rowCount:1};}};
const mocks={
 'db':{db},'whatsapp-flow-runtime':{obterFluxoPublicadoParaIA:async()=>flow},
 'whatsapp-flow-experimental-state':{lerEstadoFluxo:async()=>state,estadoCompativelComPublicado:()=>true,reservarExecucaoFluxoExperimental:async()=>true,salvarEstadoFluxoExperimental:async a=>{state={...a.estado,atualizado_em:'unchanged'};return true},concluirExecucaoFluxoExperimental:async()=>{},falharExecucaoFluxoExperimental:async()=>{}},
 'whatsapp-published-budget-save':{salvarColetaPublicada:async(c,a)=>saved.push(a.dados)},
 'meta-whatsapp':{enviarTextoWhatsapp:async(to,t)=>{sent.push(t);return {messages:[{id:'sent'}]}}},
 'whatsapp-hours':{atendimentoHumanoDisponivel:()=>false},'whatsapp-question-context':{ultimaPerguntaConfirmada:()=>null},
 'whatsapp-player-list-data':{somenteListaJogadores:()=>false},'whatsapp-resume-budget':{mensagensRetomadaComEdicoes:r=>r}
};
const actual=new Set(['whatsapp-published-clarification','whatsapp-flow-failure','whatsapp-budget-form','whatsapp-published-response','whatsapp-collection-window','whatsapp-published-response-plan','whatsapp-published-step-identity','whatsapp-menu-choice','whatsapp-explicit-input','whatsapp-published-budget-data','whatsapp-published-budget-extract','whatsapp-customer-name','commercial-name','whatsapp-catalog-auto-start']);
const cache={};function load(id){const n=id.split('/').at(-1);if(mocks[n])return mocks[n];if(cache[n])return cache[n];if(!actual.has(n))return new Proxy({},{get:(_,key)=>()=>{throw Error('Unexpected call '+n+'.'+String(key))}});const out={};cache[n]=out;const src=fs.readFileSync('lib/'+n+'.ts','utf8');const js=ts.transpileModule(n==='whatsapp-published-response'?src.replace('const motivo=String(error?.message','const motivo=String(error?.message'):src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert(!js.diagnostics?.length);vm.runInNewContext(js.outputText,{exports:out,require:load,process:{env:{}},console});return out;}
(async()=>{const r=await load('whatsapp-published-response').executarRespostaPublicada({threadId:'t',mensagemId:'3',texto:text,waId:'test'});assert(r.enviada,JSON.stringify(r));assert.deepEqual(sent,[request]);if(saved.length){assert.equal(saved[0].itens_orcamento.length,0);assert(!saved[0].__revisao_orcamento);assert.equal(saved[0].__coleta_publicada.inicio_atendimento,inicio);}assert.equal(state.bloco_atual,'solicitar-dados-orcamento-pos-catalogo');tooLong=true;state={...state,bloco_atual:'pos-catalogo',aguardando_cliente:true};const blocked=await load('whatsapp-published-response').executarRespostaPublicada({threadId:'t',mensagemId:'3',texto:text,waId:'test'});assert.equal(sent.length,1);assert.equal(blocked.motivo,'Histórico da coleta exige revisão antes de continuar.');console.log('PASS: real executor/planner request published quote details; no old items, AI calls, PDF or real sends');})();
