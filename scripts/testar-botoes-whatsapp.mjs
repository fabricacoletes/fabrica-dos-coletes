import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';
function load(file,mocks={},globals={}){const r=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(r.diagnostics.length,0);const exports={};vm.runInNewContext(r.outputText,{exports,console:{info(){}},process:{env:{META_ACCESS_TOKEN:'test',META_PHONE_NUMBER_ID:'test',META_GRAPH_VERSION:'v23.0'}},require:name=>name==='@/lib/meta-whatsapp-http'?{metaGraphFetch:globals.fetch}:mocks[name]||{},...globals});return exports;}
const helpers=load('lib/whatsapp-interactive-buttons.ts');
const menus=[['1️⃣ Camisas','2️⃣ Coletes','3️⃣ Outros produtos'],['1️⃣ Ver produtos','2️⃣ Quero um orçamento','3️⃣ Preciso de reposição'],['1️⃣ Shorts','2️⃣ Abadás','3️⃣ Catálogo completo']];
let request,enabled=true,calls=0;
const sender=load('lib/meta-whatsapp.ts',{'@/lib/whatsapp-interactive-buttons':helpers,'@/lib/db':{db:{query:async()=>({rows:[{automacao_ativa:enabled,ia_24h:true}]})}}},{fetch:async(url,options)=>{calls++;request=JSON.parse(options.body);return {ok:true,json:async()=>({messages:[{id:'wamid.test'}]})};}});
const {resolverEscolhaPublicada}=load('lib/whatsapp-menu-choice.ts');
for(const choices of menus){
 const texto='Pergunta publicada?\n\n'+choices.join('\n');
 await sender.enviarTextoWhatsapp('557100000000',texto,null,{automatico:true,opcoes:choices});
 assert.equal(request.type,'interactive');assert.equal(request.interactive.body.text,'Pergunta publicada?');
 assert.equal(request.interactive.action.buttons.length,3);
 for(const [i,button]of request.interactive.action.buttons.entries()){
  const reply={type:'interactive',interactive:{type:'button_reply',button_reply:button.reply}};
  const texto=helpers.textoRespostaInterativa(reply);
  const resolved=resolverEscolhaPublicada({id:'menu',type:'ai',choices},choices.map((c,j)=>({from:'menu',to:'destino-'+j,label:c})),texto);
  assert.equal(resolved.status,'ESCOLHIDA');assert.equal(resolved.edge.to,'destino-'+i);
 }
}
await sender.enviarTextoWhatsapp('557100000000','Mensagem sem menu');assert.equal(request.type,'text');
assert.equal(helpers.montarBotoesWhatsapp('Pergunta',menus[0]),null);
assert.equal(helpers.montarBotoesWhatsapp('Pergunta\n\n'+['A','B','C','D'].join('\n'),['A','B','C','D']),null);
assert.equal(helpers.montarBotoesWhatsapp('Pergunta\n\n'+'x'.repeat(21),['x'.repeat(21)]),null);
assert.equal(helpers.textoRespostaInterativa({type:'interactive',interactive:{type:'nfm_reply'}}),null);
assert.equal(helpers.textoRespostaInterativa({type:'button',button:{text:'Coletes'}}),'Coletes');
enabled=false;const before=calls;const blocked=await sender.enviarTextoWhatsapp('557100000000','Pergunta\n\n'+menus[0].join('\n'),null,{opcoes:menus[0]});assert.equal(blocked.blocked,true);assert.equal(calls,before);
for(const p of ['lib/whatsapp-published-response.ts','app/api/whatsapp/webhook/route.ts'])load(p);
console.log('OK: payload real interativo, três menus, todos os cliques seguem as conexões, texto comum preservado, limites e IA global respeitados.');
