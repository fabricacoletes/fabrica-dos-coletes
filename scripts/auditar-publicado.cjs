const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript'),path=require('node:path');
const cache={};function load(name){if(cache[name])return cache[name].exports;const file=path.resolve('lib',name+'.ts');const module={exports:{}};cache[name]=module;const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;vm.runInNewContext(js,{exports:module.exports,module,require:id=>{if(id.startsWith('@/lib/'))return load(id.slice(6));throw Error('Unexpected infrastructure: '+id)},console,Date,Set,Map,structuredClone,process:{env:{}},Buffer,Response});return module.exports;}
const snapshot=JSON.parse(fs.readFileSync(process.env.AUDIT_SNAPSHOT||'scripts/fixtures/fluxo-publicado-auditoria-20261110.json','utf8'));
const flow={...snapshot.fluxo.publicado,disponivel:true,problemas:[],publicado_em:snapshot.fluxo.publicado_em};
const menu=load('whatsapp-menu-choice'),audit=load('whatsapp-flow-audit'),plan=load('whatsapp-published-response-plan'),buttons=load('whatsapp-interactive-buttons'),data=load('whatsapp-published-budget-data');
const graph=audit.auditarFluxoConversacional(flow);let checks=0,issues=[],coverage=[];
function test(name,fn){try{fn();checks++;}catch(e){issues.push({name,error:e.message})}}
test('Grafo publicado',()=>assert.equal(graph.problemas.length,0,JSON.stringify(graph.problemas)));
const full=data.resumirDadosPublicados({nome_cliente:'Cliente Teste',equipe_empresa:'Equipe Teste',itens_orcamento:[{descricao:'Coletes',categoria:'COLETE',modelo:'DUPLA_FACE',quantidade:20,tamanhos:''}]});
for(const n of flow.nodes.filter(n=>n.type==='ai'&&n.choices?.length)){
 const native=buttons.montarBotoesWhatsapp(n.text+'\n\n'+n.choices.join('\n'),n.choices);
 coverage.push({id:n.id,title:n.title,choices:n.choices.length,native:Boolean(native)});
 for(let i=0;i<n.choices.length;i++)for(const text of [String(i+1),n.choices[i],menu.textoSemNumero(n.choices[i]),(i+1)+' '+menu.textoSemNumero(n.choices[i]),(i+1)+'\n'+menu.textoSemNumero(n.choices[i])]){
  test(n.id+': '+text,()=>{
   const choice=menu.resolverEscolhaPublicada(n,flow.edges,text);assert.equal(choice.status,'ESCOLHIDA');
   const result=plan.planejarRespostaEstrita(flow,{bloco_atual:n.id,aguardando_cliente:true},text,true,true,full);
   assert.ok(result.seguro||['Alteração pós-PDF necessária.','Alteração de orçamento necessária.','Coleta de orçamento necessária.'].includes(result.motivo),JSON.stringify(result));
  });
 }
 for(const within of [true,false])test('Atendente em '+n.id+' horário '+within,()=>{
  const result=plan.planejarRespostaEstrita(flow,{bloco_atual:n.id,aguardando_cliente:true},'Quero falar com uma pessoa',true,within);
  assert.ok(result.seguro,JSON.stringify(result));assert.ok(result.passos.some(p=>p.tipo==='HUMANO'));
 });
}
for(const id of ['catalogo-camisas','catalogo-coletes','catalogo-shorts','catalogo-abadas','catalogo-completo-4'])test('Catálogo publicado '+id,()=>assert.ok(flow.nodes.some(n=>n.id===id)));
for(const msg of ['sim','Sim pode gerar','1','1 Sim, pode gerar'])test('PDF confirmado '+msg,()=>{const p=plan.planejarRespostaEstrita(flow,{bloco_atual:'confirmar-dados-orcamento',aguardando_cliente:true},msg,true,true);assert.ok(p.seguro,JSON.stringify(p));assert.ok(p.passos.some(x=>x.tipo==='ORCAMENTO_PDF'))});
for(const msg of ['não','talvez','sim mas altere para 50','pode gerar com desconto'])test('PDF não autorizado '+msg,()=>{const p=plan.planejarRespostaEstrita(flow,{bloco_atual:'confirmar-dados-orcamento',aguardando_cliente:true},msg,true,true);assert.ok(!p.passos.some(x=>x.tipo==='ORCAMENTO_PDF'))});
for(const id of ['pos-catalogo','pos-catalogo-camisas','pos-catalogo-coletes','pos-catalogo-shorts','pos-catalogo-abadas'])for(const msg of ['Quanto custa?','Quero um orçamento','1'])test('Catálogo → coleta '+id+' '+msg,()=>{const p=plan.planejarRespostaEstrita(flow,{bloco_atual:id,aguardando_cliente:true},msg,true,true,full);assert.ok(p.seguro,JSON.stringify(p));assert.equal(p.estado.bloco_atual,'confirmar-dados-orcamento')});
for(const name of ['ENCONTRADO','NAO_ENCONTRADO','AMBIGUO'])test('Reposição '+name,()=>{const p=plan.planejarRespostaEstrita(flow,{bloco_atual:'pedir-identificacao-reposicao',aguardando_cliente:true},'Equipe Teste',true,true,null,'Equipe Teste',{status:name,venda:name==='ENCONTRADO'?{id:'test',numero:1}:null});assert.ok(p.seguro,JSON.stringify(p));assert.equal(p.estado.bloco_atual,name==='ENCONTRADO'?'perguntar-itens-reposicao':'aguardar-atendimento-humano')});
for(const state of ['solicitar-dados-orcamento-pos-catalogo','perguntar-dados-faltantes'])for(const [request,category] of [['Manda foto dos modelos de camisas','CAMISA'],['Me envia o catálogo de coletes','COLETE'],['Quero ver os modelos de shorts','SHORT'],['Me manda fotos de abadás','ABADA']])test('Interrupção catálogo '+state+' '+category,()=>{
 const p=plan.planejarRespostaEstrita(flow,{bloco_atual:state,aguardando_cliente:true},request,true,true);
 assert.ok(p.seguro,JSON.stringify(p));assert.ok(p.passos.some(x=>x.tipo==='CATALOGO'&&x.categoria===category));
});
for(const within of [true,false])for(const state of flow.nodes.filter(n=>n.type==='ai'&&flow.edges.some(e=>e.from===n.id)))for(const msg of ['Atendente','Chama um vendedor','Quero falar com uma pessoa','Quero falar com a Tainá'])test('Humano em qualquer espera '+state.id+' '+msg+' '+within,()=>{
 const p=plan.planejarRespostaEstrita(flow,{bloco_atual:state.id,aguardando_cliente:true},msg,true,within);assert.ok(p.seguro,JSON.stringify(p));assert.ok(p.passos.some(x=>x.tipo==='HUMANO'));
});
const product=load('whatsapp-published-budget-products');
const catalog=[{id:'p',codigo:'01',nome:'Colete dupla face sublimação total',ativo:true,preco:'28.75',unidade:'UND',tamanho:'P ao GG',automacao_ativa:true,adicional_xg_xgg:true},{id:'xg',codigo:'02',nome:'ADICIONAL XG',ativo:true,preco:8,unidade:'UND',tamanho:'TAMANHO XG',automacao_ativa:true,uso_interno:true}];
test('Preço real em centavos e quantidade',()=>{const p=product.resolverItensPdfPublicado(full.dados,catalog);assert.equal(p.total,575);assert.equal(p.itens[0].quantidade,20)});
test('Tamanho especial discriminado',()=>{const p=product.resolverItensPdfPublicado({...full.dados,itens_orcamento:[{...full.dados.itens_orcamento[0],tamanhos:'18 M, 2 XG'}]},catalog);assert.equal(p.total,591);assert.equal(p.itens.length,2)});
for(const sizes of ['XG','18 M, 3 XG','20 infantil'])test('Tamanho sem composição '+sizes,()=>assert.throws(()=>product.resolverItensPdfPublicado({...full.dados,itens_orcamento:[{...full.dados.itens_orcamento[0],tamanhos:sizes}]},catalog)));
test('Catálogo ambíguo bloqueado',()=>assert.throws(()=>product.resolverItensPdfPublicado(full.dados,[...catalog,{...catalog[0],id:'duplicate'}])));
test('Preço zero bloqueado',()=>assert.throws(()=>product.resolverItensPdfPublicado(full.dados,[{...catalog[0],preco:0}])));
const partial=data.resumirDadosPublicados({nome_cliente:'Cliente Teste',equipe_empresa:'',itens_orcamento:[{categoria:'COLETE',descricao:'Coletes',modelo:'',quantidade:20,tamanhos:''}]});
test('Perguntar só o que falta',()=>{assert.equal(partial.faltantes.join(','),'modelo');const request=flow.nodes.find(n=>n.id==='solicitar-dados-orcamento-pos-catalogo').text;const text=data.perguntasPublicadas(request,partial.faltantes,partial.dados);assert.ok(/Modelo/.test(text));assert.ok(!/Nome|Quantidade de cada/.test(text))});
test('Shorts abaixo do mínimo exigem conferência',()=>assert.throws(()=>product.resolverItensPdfPublicado({itens_orcamento:[{categoria:'SHORT',modelo:'DUPLA_FACE',quantidade:2,tamanhos:''}]},catalog),/mínimo de 12/));
for(const msg of ['20 coletes','12 camisas dupla face','2 shorts','30 abadás'])test('Quantidade não é número de menu '+msg,()=>assert.equal(menu.resolverEscolhaPublicada(flow.nodes.find(n=>n.id==='pos-catalogo'),flow.edges,msg).status,'NAO_CORRESPONDE'));
test('Categoria numerada publicada continua válida',()=>assert.equal(menu.resolverEscolhaPublicada(flow.nodes.find(n=>n.id==='escolher-categoria-produtos'),flow.edges,'2 Coletes').status,'ESCOLHIDA'));
const clarification=load('whatsapp-published-clarification');
test('Esclarecimento mantém menu publicado',()=>{const n=flow.nodes.find(n=>n.id==='pos-catalogo');assert.equal(clarification.esclarecimentoPublicado(flow,{bloco_atual:n.id,aguardando_cliente:true}),n.text+'\n\n'+n.choices.join('\n'))});
test('Esclarecimento pede somente modelo ausente',()=>{const text=clarification.esclarecimentoPublicado(flow,{bloco_atual:'perguntar-dados-faltantes',aguardando_cliente:true},{...partial.dados,__coleta_publicada:{versao:flow.publicado_em}});assert.ok(/Modelo/.test(text));assert.ok(!/Nome|Quantidade de cada/.test(text))});
test('Esclarecimento não reutiliza confirmação antiga',()=>assert.equal(clarification.esclarecimentoPublicado(flow,{bloco_atual:'confirmar-dados-orcamento',aguardando_cliente:true},{...full.dados,__coleta_publicada:{versao:'2026-01-01'}}),null));
const result={date:new Date().toISOString(),published:flow.publicado_em,nodes:flow.nodes.length,edges:flow.edges.length,options:graph.opcoes,checks,failed:issues.length,issues,coverage,realMessages:0,productionWrites:0};fs.writeFileSync('resultado-auditoria-publicado.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));if(issues.length)process.exitCode=1;
