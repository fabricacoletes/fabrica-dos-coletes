import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';
const cache={};function load(path,mocks={}){if(cache[path])return cache[path];const exports={};const source=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;vm.runInNewContext(source,{exports,require:id=>{if(id in mocks)return mocks[id];throw Error('Unexpected dependency '+id)},structuredClone,Set,Map,Date,console});return cache[path]=exports;}
const menu=load('lib/whatsapp-menu-choice.ts'),identity=load('lib/whatsapp-published-step-identity.ts');
const data=load('lib/whatsapp-published-budget-data.ts');
const plan=load('lib/whatsapp-published-response-plan.ts',{'@/lib/whatsapp-menu-choice':menu,'@/lib/whatsapp-published-step-identity':identity,'@/lib/whatsapp-published-budget-data':data,'@/lib/whatsapp-explicit-input':{categoriaCatalogoExplicita:()=>null}});
const audit=load('lib/whatsapp-flow-audit.ts',{'@/lib/whatsapp-menu-choice':menu});
const fixture=JSON.parse(fs.readFileSync(process.env.AUDIT_FLOW_FIXTURE||'scripts/fixtures/fluxo-conversacional-legado.json','utf8'));
const revised=audit.organizarFluxoConversacional(fixture),f={...revised.fluxo,disponivel:true,problemas:[],publicado_em:'2026-10-28T01:01:33Z'};
assert.equal(revised.antes.blocos,101);assert.equal(revised.antes.conexoes,176);
assert.equal(revised.depois.problemas.length,0,JSON.stringify(revised.depois.problemas));
const signature=g=>JSON.stringify({nodes:g.nodes.slice().sort((a,b)=>a.id.localeCompare(b.id)),edges:g.edges.slice().sort((a,b)=>a.id.localeCompare(b.id))});
assert.ok(signature(audit.organizarFluxoConversacional(f).fluxo)===signature(f),'A organização deve ser idempotente.');
const state=id=>({bloco_atual:id,aguardando_cliente:true});let checks=0;
for(const no of fixture.nodes.filter(n=>n.type==='ai'&&n.choices?.length))for(let i=0;i<no.choices.length;i++){
 const c=no.choices[i],t=menu.textoSemNumero(c),number=String(i+1);
 for(const text of [number,c,t,number+' '+t,number+'\n'+t,number+t]){
  const r=menu.resolverEscolhaPublicada(no,fixture.edges,text);assert.equal(r.status,'ESCOLHIDA',no.id+': '+text);checks++;
 }
}
for(const no of f.nodes.filter(n=>n.type==='ai'&&n.choices?.length))for(let i=0;i<no.choices.length;i++){
 const c=no.choices[i],t=menu.textoSemNumero(c),number=String(i+1);
 for(const text of [number,c,t,number+' '+t,number+'\n'+t,number+t]){
  const r=plan.planejarRespostaEstrita(f,state(no.id),text,true,true);
  assert.ok(r.seguro||['Coleta de orçamento necessária.','Alteração de orçamento necessária.','Alteração pós-PDF necessária.'].includes(r.motivo),JSON.stringify({id:no.id,text,r}));
  checks++;
 }
 assert.equal(menu.resolverEscolhaPublicada(no,f.edges,'99').status,'NUMERO_INVALIDO');checks++;
 if(no.choices.length>1){assert.equal(menu.resolverEscolhaPublicada(no,f.edges,'1 '+menu.textoSemNumero(no.choices[1])).status,'NUMERO_TEXTO_DIVERGENTES');checks++;}
}
const get=id=>f.nodes.find(n=>n.id===id);
for(const n of f.nodes.filter(n=>n.type==='customer'&&f.edges.some(e=>e.from===n.id&&e.sourceHandle==='__default'))){assert.equal(menu.opcoesQueExigemConexao(n,f.edges).length,0);checks++;}
const customer={id:'livre',type:'customer',examples:['Exemplo um','Exemplo dois']};
assert.equal(menu.opcoesQueExigemConexao(customer,[{from:'livre',to:'coleta',sourceHandle:'__default'}]).length,0);
assert.equal(menu.opcoesQueExigemConexao(customer,[]).length,2);checks+=2;
for(const id of ['pos-catalogo','pos-catalogo-camisas','pos-catalogo-coletes','pos-catalogo-shorts','pos-catalogo-abadas'])for(const text of ['Quero orçamento','1 Quero orçamento','1\nQuero orçamento','1Quero orçamento','Orçamento','Solicitar um orçamento']){
 assert.equal(menu.resolverEscolhaPublicada(get(id),f.edges,text).edge.to,'tag-gerar-orcamento');checks++;
}
assert.equal(menu.resolverEscolhaPublicada(get('boas-vindas'),f.edges,'1').edge.to,'escolher-categoria-produtos');
assert.equal(menu.resolverEscolhaPublicada(get('pos-catalogo'),f.edges,'1').edge.to,'tag-gerar-orcamento');
assert.equal(menu.resolverEscolhaPublicada(get('dados-orcamento-faltando'),f.edges,'1').status,'SEM_MENU');checks+=3;
for(const dentro of [true,false]){
 const r=plan.planejarRespostaEstrita(f,state('boas-vindas'),'4',true,dentro);assert.equal(r.seguro,true,JSON.stringify(r));assert.ok(r.passos.some(p=>p.tipo==='HUMANO'));checks++;
}
let r=plan.planejarRespostaEstrita(f,state('boas-vindas'),'3',true,true);assert.equal(r.seguro,true,JSON.stringify(r));assert.ok(r.passos.some(p=>p.tipo==='ETIQUETA_REPOSICAO'));checks++;
for(const status of ['ENCONTRADO','NAO_ENCONTRADO','AMBIGUO']){
 r=plan.planejarRespostaEstrita(f,state('pedir-identificacao-reposicao'),'Equipe Teste',true,true,null,'Equipe Teste',{status,venda:status==='ENCONTRADO'?{id:'fixture',numero:123,equipe_empresa:'Equipe Teste'}:null});
 assert.equal(r.seguro,true,JSON.stringify(r));assert.equal(r.estado.bloco_atual,status==='ENCONTRADO'?'perguntar-itens-reposicao':'aguardar-atendimento-humano');checks++;
}
r=plan.planejarRespostaEstrita(f,state('perguntar-itens-reposicao'),'Quero uma camisa P',true,true);assert.equal(r.seguro,true,JSON.stringify(r));assert.ok(r.passos.some(p=>p.tipo==='HUMANO'));checks++;
r=plan.planejarRespostaEstrita(f,state('condicoes-pagamento-pos-pdf'),'2 Cartão',true,true);assert.equal(r.seguro,true,JSON.stringify(r));assert.ok(r.passos.some(p=>p.tipo==='HUMANO'));checks++;
r=plan.planejarRespostaEstrita(f,state('condicoes-pagamento-pos-pdf'),'1 PIX',true,true);assert.equal(r.seguro,true,JSON.stringify(r));assert.ok(r.passos.some(p=>p.tipo==='PIX_CADASTRADO'));checks++;
const partial=data.resumirDadosPublicados({nome_cliente:'Cliente Teste',itens_orcamento:[]});
r=plan.planejarRespostaEstrita(f,state('enviar-orcamento-pronto'),'2 Quero alterar',true,true,{...partial,somenteIniciarRevisao:true});assert.equal(r.seguro,true,JSON.stringify(r));assert.equal(r.estado.bloco_atual,'perguntar-alteracao-orcamento');assert.ok(r.passos.some(p=>p.tipo==='DADOS_COLETADOS'));checks++;
assert.equal(f.nodes.some(n=>n.type==='payment'),false);
assert.equal(f.nodes.some(n=>n.type==='label'&&['AGUARDANDO PAGAMENTO','LAYOUT EM DESENVOLVIMENTO','EM PRODUÇÃO'].includes(n.title)),false);checks+=2;
for(const no of f.nodes)if(no.interaction==='INTERNO')assert.notEqual(no.type,'ai');
const bad=structuredClone(f);bad.edges.push({...bad.edges.find(e=>e.from==='pos-catalogo'),id:'duplicate',to:'escolher-categoria-produtos'});assert.ok(audit.auditarFluxoConversacional(bad).problemas.length);checks++;
const question=load('lib/whatsapp-question-context.ts',{'@/lib/whatsapp-published-step-identity':identity});
const history=[{id:'asked',direcao:'SAIDA',tipo:'TEXT',raw_json:{origem:'FLUXO_PUBLICADO_ESTRITO',bloco:'pos-catalogo',publicado_em:f.publicado_em}},{id:'clarify',direcao:'SAIDA',tipo:'TEXT',raw_json:{origem:'ESCLARECIMENTO_IA'}}];
assert.equal(question.ultimaPerguntaConfirmada(f,history).bloco_atual,'pos-catalogo');assert.equal(question.ultimaPerguntaConfirmada(f,[...history,{direcao:'SAIDA',tipo:'TEXT',enviado_por:'seller',raw_json:{}}]),null);checks+=2;
const resume=load('lib/whatsapp-resume-inference.ts',{'@/lib/whatsapp-published-step-identity':identity,'@/lib/whatsapp-published-response-plan':plan});
const unsupported={id:'meta-event',direcao:'ENTRADA',tipo:'UNSUPPORTED',texto:null,raw_json:{type:'unsupported'}};
const incoming=(texto,tipo='TEXT')=>({id:'client',direcao:'ENTRADA',tipo,texto});
for(const greeting of ['Bom dia','Bom dia!','Olá','Boa tarde','Boa noite','Oi, tudo bem?']){
 const messages=[unsupported,incoming(greeting)];
 const result=resume.inferirEtapaRetomada(f,{},messages,{});
 assert.equal(result.erro,undefined,JSON.stringify(result));assert.equal(result.pendente,true);assert.equal(result.base.id,'client');
 const response=plan.planejarRespostaEstrita(f,result.estado,greeting,true,true);
 assert.equal(response.seguro,true,JSON.stringify(response));assert.ok(response.passos.some(p=>p.tipo==='TEXTO'),JSON.stringify(response));
 assert.equal(messages.length,2,'Preservar histórico original');checks++;
}
for(const pending of [incoming(null,'AUDIO'),incoming(null,'IMAGE'),incoming(null,'DOCUMENT'),incoming(null,'UNSUPPORTED')]){
 const result=resume.inferirEtapaRetomada(f,{},[incoming('Bom dia'),pending],{});
 assert.ok(result.erro,'Não ignorar a última entrada nem mídias pendentes');checks++;
}
assert.ok(resume.inferirEtapaRetomada(f,{},[unsupported],{}).erro);checks++;
assert.ok(resume.inferirEtapaRetomada(f,{},[incoming(null,'IMAGE'),incoming('Bom dia')],{}).erro);checks++;
assert.ok(resume.inferirEtapaRetomada(f,{},[unsupported,incoming('Bom dia')],{quantidade:10}).erro);checks++;
assert.ok(resume.inferirEtapaRetomada(f,{},[{...unsupported,texto:'Informação desconhecida'},incoming('Bom dia')],{}).erro);checks++;
console.log(JSON.stringify({result:'SUCCESS',checks,blocosOriginais:revised.antes.blocos,conexoesOriginais:revised.antes.conexoes,blocosAtivos:revised.depois.blocos,conexoesAtivas:revised.depois.conexoes,opcoes:revised.depois.opcoes,arquivados:revised.arquivados.length,realMessages:0,productionWrites:0}));
