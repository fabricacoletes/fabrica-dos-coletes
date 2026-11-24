import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
const root=process.env.MENU_SOURCE_ROOT||'.';
const code=p=>ts.transpileModule(fs.readFileSync(root+'/'+p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(path,mocks={}){const exports={};vm.runInNewContext(code(path),{exports,require:id=>{if(!(id in mocks))throw Error('Unexpected dependency '+id);return mocks[id]},process:{env:{OPENAI_API_KEY:'fixture',OPENAI_MODEL:'fixture'}},console,Date,Set,Map});return exports;}
const data=load('lib/whatsapp-published-budget-data.ts');
const names=load('lib/whatsapp-customer-name.ts');
const explicit=load('lib/whatsapp-explicit-input.ts',{'@/lib/whatsapp-customer-name':names,'@/lib/whatsapp-published-budget-data':data});
const identity=load('lib/whatsapp-published-step-identity.ts');
const menu=load('lib/whatsapp-menu-choice.ts');
const question=load('lib/whatsapp-question-context.ts',{'@/lib/whatsapp-published-step-identity':identity});
const plan=load('lib/whatsapp-published-response-plan.ts',{'@/lib/whatsapp-menu-choice':menu,'@/lib/whatsapp-published-step-identity':identity,'@/lib/whatsapp-explicit-input':{categoriaCatalogoExplicita:()=>null},'@/lib/whatsapp-published-budget-data':data});
const extract=load('lib/whatsapp-published-budget-extract.ts',{'@/lib/whatsapp-explicit-input':{},'@/lib/whatsapp-budget-form':{},'@/lib/whatsapp-customer-name':names,'@/lib/whatsapp-ai-usage':{},'@/lib/whatsapp-published-budget-data':data});
const version='2026-10-27T22:15:35.853Z';
const ask='Para preparar seu orçamento, informe:\n\n1️⃣ Nome e sobrenome do responsável\n2️⃣ Produto(s) desejado(s)\n3️⃣ Modelo (face única ou dupla face)\n4️⃣ Quantidade de cada produto\n5️⃣ Tamanhos (se souber)\n\nhttps://example.test/orcamento-online';
const askFormatted=ask.replace(/^[1-5]️⃣ /gmu,'• ');
const menus=['boas-vindas','pos-catalogo','pos-catalogo-camisas','pos-catalogo-coletes','pos-catalogo-shorts','pos-catalogo-abadas','explicar-face-unica-dupla-face'];
const flow={disponivel:true,problemas:[],publicado_em:version,nodes:[
 ...menus.map(id=>({id,type:'ai',text:'Como deseja continuar?',choices:id==='boas-vindas'?['1️⃣ Ver produtos','2️⃣ Quero um orçamento']:['1️⃣ Quero um orçamento','2️⃣ Ver outra categoria','3️⃣ Tenho uma dúvida']})),
 {id:'tag-gerar-orcamento',type:'label',title:'GERAR ORÇAMENTO'},
 {id:'solicitar-dados-orcamento-pos-catalogo',type:'ai',text:ask},
 {id:'cliente-responde-dados-orcamento-inicial',type:'customer'},
 {id:'ler-contexto-orcamento',type:'collect'},
 {id:'dados-orcamento-faltando',type:'condition',choices:['Sim','Não']},
 {id:'perguntar-dados-faltantes',type:'ai',text:'{perguntas_dados_faltantes}'},
 {id:'confirmar-dados-orcamento',type:'ai',text:'Confira: {resumo_do_orcamento}',choices:['Sim, pode gerar']},
 {id:'escolher-categoria-produtos',type:'ai',text:'Qual categoria deseja conhecer?',choices:['Camisas','Coletes']},
 {id:'duvida',type:'ai',text:'Explicação publicada.'}],edges:[
 ...menus.flatMap(id=>[{id:id+'-budget',from:id,to:'tag-gerar-orcamento',sourceHandle:id==='boas-vindas'?'2️⃣ Quero um orçamento':'1️⃣ Quero um orçamento'},
 {id:id+'-other',from:id,to:'escolher-categoria-produtos',sourceHandle:id==='boas-vindas'?'1️⃣ Ver produtos':'2️⃣ Ver outra categoria'},
 ...(id==='boas-vindas'?[]:[{id:id+'-doubt',from:id,to:'duvida',sourceHandle:'3️⃣ Tenho uma dúvida'}])]),
 ...[['tag-gerar-orcamento','solicitar-dados-orcamento-pos-catalogo'],['solicitar-dados-orcamento-pos-catalogo','cliente-responde-dados-orcamento-inicial'],['cliente-responde-dados-orcamento-inicial','ler-contexto-orcamento'],['ler-contexto-orcamento','dados-orcamento-faltando'],['perguntar-dados-faltantes','ler-contexto-orcamento']].map(([from,to],i)=>({id:'default'+i,from,to,sourceHandle:'__default'})),
 {id:'missing',from:'dados-orcamento-faltando',to:'perguntar-dados-faltantes',sourceHandle:'Sim'},
 {id:'complete',from:'dados-orcamento-faltando',to:'confirmar-dados-orcamento',sourceHandle:'Não'}]};
async function run(id,text,options={}){
 let state={bloco_atual:id,aguardando_cliente:true,atualizado_em:'same'};const sent=[],errors=[],saved=[];let extracted=0;let human=0;
 const fonts=options.fonts||['Gostaria de conhecer o catálogo de produtos.','5',text];
 const query=async(sql,args=[])=>{
  if(sql.includes("SELECT raw_json->>'origem' AS origem"))return {rows:[{origem:options.lastClarification?'ESCLARECIMENTO_IA':'FLUXO_PUBLICADO_ESTRITO'}]};
  if(sql.includes('advisory'))return {rows:[{ok:true}]};
  if(sql.includes('SELECT EXISTS'))return {rows:[{existe:true}]};
  if(sql.includes('SELECT * FROM whatsapp_configuracao'))return {rows:[{}]};
  if(sql.includes('pergunta_revisada'))return {rows:[{pergunta_revisada:options.renew?{bloco:id,versao:version}:null}]};
  if(sql.includes('SELECT dados_coletados'))return {rows:[{dados_coletados:options.memory||{},nome:null}]};
  if(sql.includes("AND direcao='ENTRADA'")&&sql.includes('SELECT id,meta_message_id'))return {rows:fonts.slice().reverse().map(texto=>({direcao:'ENTRADA',tipo:'TEXT',texto}))};
  if(sql.includes('SELECT modo_atendimento'))return {rows:[{modo_atendimento:options.disabled?'AGUARDANDO':'IA',aguardando_humano:false}]};
  if(sql.includes('SELECT publicado_em'))return {rows:[{publicado_em:options.changed?'2026-10-28T00:00:00Z':version}]};
  if(sql.includes('SELECT automacao_ativa'))return {rows:[{automacao_ativa:true,ia_24h:true,fluxo_ia_ativo:true}]};
  if(sql.startsWith('UPDATE whatsapp_threads SET aguardando_humano=true'))return {rowCount:1,rows:[{id:'fixture'}]};
  if(sql.includes('SELECT id FROM whatsapp_thread_mensagens'))return {rows:[{id:'entry'}]};
  if(sql.includes('SET erro_ia=$2'))errors.push(args[1]);
  return {rows:[],rowCount:1};
 };
 const db={query,connect:async()=>({query,release(){}})};
 const imports=Object.fromEntries([...fs.readFileSync(root+'/lib/whatsapp-published-response.ts','utf8').matchAll(/from "([^"]+)"/g)].map(m=>[m[1],{}]));
 Object.assign(imports,{
  '@/lib/whatsapp-catalog-auto-start':load('lib/whatsapp-catalog-auto-start.ts'),
  '@/lib/whatsapp-collection-window':load('lib/whatsapp-collection-window.ts'),
  '@/lib/whatsapp-published-clarification':load('lib/whatsapp-published-clarification.ts',{'@/lib/whatsapp-published-budget-data':data}),
  '@/lib/whatsapp-flow-failure':load('lib/whatsapp-flow-failure.ts'),
  '@/lib/db':{db},'@/lib/whatsapp-explicit-input':explicit,'@/lib/whatsapp-menu-choice':menu,'@/lib/whatsapp-question-context':question,'@/lib/whatsapp-published-response-plan':plan,'@/lib/whatsapp-published-budget-data':data,
  '@/lib/whatsapp-published-step-identity':identity,
  '@/lib/whatsapp-published-budget-extract':{coletaInicialParaEsclarecer:extract.coletaInicialParaEsclarecer,extrairDadosOrcamentoPublicado:async()=>{extracted++;if(options.collection)return options.collection;throw Error(options.techError||'Dados do orçamento sem interpretação segura.')}},
  '@/lib/whatsapp-flow-runtime':{obterFluxoPublicadoParaIA:async()=>options.flow||flow},
  '@/lib/whatsapp-flow-experimental-state':{lerEstadoFluxo:async()=>state,estadoCompativelComPublicado:()=>true,reservarExecucaoFluxoExperimental:async()=>!options.reserved,salvarEstadoFluxoExperimental:async x=>{state=x.estado;return true},concluirExecucaoFluxoExperimental:async()=>{},falharExecucaoFluxoExperimental:async()=>{}},
  '@/lib/whatsapp-customer-name':{nomeExplicitoNaMensagem:()=>null,apresentacaoNaBoasVindas:()=>null},
  '@/lib/whatsapp-resume-budget':{mensagensRetomadaComEdicoes:r=>r},
  '@/lib/whatsapp-player-list-data':{somenteListaJogadores:()=>false},
  '@/lib/whatsapp-published-budget-save':{salvarColetaPublicada:async(c,a)=>saved.push(a.dados)},
  '@/lib/whatsapp-label-flow':{definirEtiquetaEtapaWhatsapp:async()=>{},marcarEtiquetaHumanizadaWhatsapp:async()=>{human++;}},
  '@/lib/whatsapp-hours':{atendimentoHumanoDisponivel:()=>false},
  '@/lib/meta-whatsapp':{enviarTextoWhatsapp:async(to,text)=>{sent.push(text);return {messages:[{id:'confirmed'}]}}}
 });
 const result=await load('lib/whatsapp-published-response.ts',imports).executarRespostaPublicada({threadId:'fixture',mensagemId:'entry',texto:text,waId:'fixture'});
 return {result,sent,errors,state,extracted,saved,human};
}
let checks=0;
for(const id of menus)for(const text of [id==='boas-vindas'?'2':'1','1️⃣ Quero um orçamento','Quero um orçamento']){
 if(id==='boas-vindas'&&text.startsWith('1️⃣'))continue;
 const r=await run(id,text);assert.equal(r.result.enviada,true,JSON.stringify(r));assert.equal(r.sent[0],askFormatted);assert.equal(r.extracted,0);assert.equal(r.state.bloco_atual,'solicitar-dados-orcamento-pos-catalogo');checks++;
}
for(const id of menus.filter(id=>id.startsWith('pos-catalogo'))){const r=await run(id,'Orçamento');assert.equal(r.result.enviada,true,JSON.stringify(r));assert.equal(r.sent[0],askFormatted);checks++;}
for(const o of [{disabled:true},{changed:true},{reserved:true}]){const r=await run('pos-catalogo','1',o);assert.equal(r.sent.length,0);checks++;}
let r=await run('pos-catalogo','1',{fonts:['Nome Completo: Nilson Franco','1']});assert.equal(r.result.enviada,true,JSON.stringify(r));assert.ok(r.saved.some(d=>d.nome_cliente==='Nilson Franco'));assert.ok(!r.sent[0].includes('Nome e sobrenome'));checks++;
r=await run('pos-catalogo','1',{fonts:['Mensagem antiga sem dados comerciais','1'],techError:'API de IA: indisponível'});assert.equal(r.sent.length,0);checks++;
const ambiguous={...flow,edges:[...flow.edges,{id:'ambiguous',from:'pos-catalogo',to:'duvida',sourceHandle:'1️⃣ Quero um orçamento'}]};assert.equal(plan.entradaMenuOrcamentoPublicada(ambiguous,{bloco_atual:'pos-catalogo',aguardando_cliente:true},'1'),false);checks++;
for(const text of ['2','3','9','não quero orçamento','1 e 2'])assert.equal(plan.entradaMenuOrcamentoPublicada(flow,{bloco_atual:'pos-catalogo',aguardando_cliente:true},text),false);
const css=fs.readFileSync(root+'/app/globals.css','utf8');assert.ok(!css.includes('.wa-assignment-hint{flex-basis:100%'));checks++;
const old=structuredClone(flow);
for(const n of old.nodes)if(n.id.startsWith('pos-catalogo'))n.choices=['1️⃣ Solicitar um orçamento','2️⃣ Conhecer outros produtos','3️⃣ Tirar uma dúvida'];
for(const e of old.edges)if(e.from.startsWith('pos-catalogo'))e.sourceHandle=e.sourceHandle.replace('Quero um orçamento','Solicitar um orçamento').replace('Ver outra categoria','Conhecer outros produtos').replace('Tenho uma dúvida','Tirar uma dúvida');
for(const id of menus.filter(id=>id.startsWith('pos-catalogo')))for(const text of ['1','1️⃣','1️⃣ Solicitar um orçamento','Solicitar um orçamento','Quero um orçamento','Orçamento']){
 r=await run(id,text,{flow:old});assert.equal(r.result.enviada,true,JSON.stringify(r));assert.equal(r.sent[0],askFormatted);checks++;
}
for(const id of menus.filter(id=>id.startsWith('pos-catalogo'))){
 const a=identity.estruturaEtapaPublicada(old,id),b=identity.estruturaEtapaPublicada(flow,id);
 assert.equal(identity.estruturasEtapaEquivalentes(a,b),true);
 const changed=structuredClone(flow);changed.edges.find(e=>e.from===id).to='duvida';
 assert.equal(identity.estruturasEtapaEquivalentes(a,identity.estruturaEtapaPublicada(changed,id)),false);checks++;
}
const collected=data.resumirDadosPublicados({nome_cliente:'Nilson Franco',equipe_empresa:'Equipe Teste',itens_orcamento:[{categoria:'COLETE',modelo:'DUPLA_FACE',quantidade:30,tamanhos:[]}]});
r=await run('pos-catalogo','1',{fonts:['Nome Completo: Nilson Franco','Quero 30 coletes dupla face','1'],collection:collected});
assert.equal(r.result.enviada,true,JSON.stringify(r));assert.equal(r.extracted,1);assert.equal(r.state.bloco_atual,'confirmar-dados-orcamento');assert.ok(r.sent[0].includes('Nilson Franco'));checks++;
const inference=load('lib/whatsapp-resume-inference.ts',{'@/lib/whatsapp-published-step-identity':identity,'@/lib/whatsapp-published-response-plan':plan});
const before=identity.estruturaEtapaPublicada(old,'pos-catalogo');
const resumed=inference.inferirEtapaRetomada(flow,{bloco_atual:'pos-catalogo',versao_publicada_em:'2026-10-26T00:00:00Z'},[{direcao:'SAIDA',tipo:'TEXT',texto:'Mensagem anterior',raw_json:{origem:'FLUXO_PUBLICADO_ESTRITO',bloco:'pos-catalogo',publicado_em:'2026-10-26T00:00:00Z',estrutura_bloco:before}},{direcao:'ENTRADA',tipo:'TEXT',texto:'1'}],{});
assert.equal(resumed.estado?.bloco_atual,'pos-catalogo');assert.equal(resumed.pendente,true);checks++;
for(const text of ['1 Quero orçamento','1\nQuero orçamento','1Quero orçamento']){r=await run('pos-catalogo',text);assert.equal(r.result.enviada,true,JSON.stringify(r));assert.equal(r.sent[0],askFormatted);checks++;}
r=await run('solicitar-dados-orcamento-pos-catalogo','Quero orçamento');assert.equal(r.sent.length,0);assert.ok(r.result.motivo.includes('já recebida'));checks++;
r=await run('pos-catalogo','1',{renew:true});assert.equal(r.sent[0],'Como deseja continuar?\n\n1️⃣ Quero um orçamento\n2️⃣ Ver outra categoria\n3️⃣ Tenho uma dúvida');assert.equal(r.extracted,0);checks++;
r=await run('pos-catalogo','1',{renew:true,disabled:true});assert.equal(r.sent.length,0);checks++;
r=await run('boas-vindas','9',{lastClarification:true});
assert.equal(r.sent.length,0);assert.equal(r.human,1);checks++;
r=await run('boas-vindas','9');assert.equal(r.sent[0],'Como deseja continuar?\n\n1️⃣ Ver produtos\n2️⃣ Quero um orçamento');assert.equal(r.human,0);checks++;
const memory={nome_cliente:'Valeson Barbosa de sena',equipe_empresa:'',itens_orcamento:[{categoria:'CAMISA',descricao:'Camisas',quantidade:12,modelo:'',tamanhos:''}],__coleta_publicada:{versao:version,fontes:['Presiso de 12 camisa']}};
r=await run('perguntar-dados-faltantes','3',{memory});assert.equal(r.extracted,0);assert.equal(r.sent[0],'• Modelo (face única ou dupla face)');assert.equal(r.saved[0].itens_orcamento[0].quantidade,12);checks++;
const guiado={nome_cliente:'',equipe_empresa:'',itens_orcamento:[{categoria:'COLETE',descricao:'Coletes',modelo:'',quantidade:null,tamanhos:''}],__coleta_publicada:{versao:version,fontes:[]}};
r=await run('perguntar-dados-faltantes','Roberto Filho\nDupla face\n12',{memory:guiado});
assert.equal(r.extracted,0);assert.equal(r.result.enviada,true,JSON.stringify(r));assert.equal(r.state.bloco_atual,'confirmar-dados-orcamento');assert.ok(r.sent[0].includes('Roberto Filho'));assert.ok(r.sent[0].includes('12'));assert.ok(r.sent[0].includes('dupla face'));assert.equal(r.saved[0].itens_orcamento[0].quantidade,12);checks++;
r=await run('perguntar-dados-faltantes','Roberto Filho\nDupla face\n12',{memory:guiado,disabled:true});assert.equal(r.sent.length,0);checks++;
console.log(JSON.stringify({checks,realMessages:0,productionWrites:0,result:'SUCCESS'}));

