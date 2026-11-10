const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),ts=require('typescript');
const file=ts.createSourceFile('webhook.ts',fs.readFileSync('app/api/whatsapp/webhook/route.ts','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const fn=file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='processMessage');assert(fn);
let checks=0;
function compile(source,context){const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,console,Date,process:{env:{}},...context});return exports;}
(async()=>{
 for(const text of ['Gerar orçamento '+'a'.repeat(48),'Quero um orçamento']){
  let called=0,reopened=0,queues=0;
  const context={ativarIAPorPedidoCatalogo:async()=>null,nomeOuNull:x=>x,findClient:async()=>({id:'c',ativo:true}),textoRespostaInterativa:()=>null,
   reabrirConversaComMensagemNova:async()=>reopened++,ensureWhatsappOwnershipSchema:async()=>{},
   receberPedidoLink:async(t,id,wa,onReview)=>{called++;assert.equal(t,text);assert.equal(id,'thread');assert.equal(wa,'test');assert.equal(typeof onReview,'function');const handled=t.startsWith('Gerar orçamento ');if(handled)await onReview();return handled},
   encaminharFalhaFluxoParaEquipe:async(_db,t,m)=>{assert.equal(t,'thread');assert.equal(m,'incoming');queues++},
   db:{query:async(sql)=>({rowCount:1,rows:sql.includes('INSERT INTO whatsapp_threads')?[{id:'thread',cliente_id:'c',ativo:true,modo_atendimento:'AGUARDANDO'}]:sql.includes('RETURNING id')?[{id:'incoming'}]:[{total:1}]})}
  };
  const api=compile(fn.getText(file)+'\nexports.run=processMessage;',context);
  await api.run({from:'test',id:'meta',type:'text',text:{body:text}},{profile:{name:'Teste'}});
  assert.equal(called,1);assert.equal(reopened,1);assert.equal(queues,text.startsWith('Gerar orçamento ')?1:0);checks+=7;
 }
 const dispatch=fn.body.statements.find(n=>ts.isIfStatement(n)&&n.expression.getText(file)==='atendimentoIaAtivo');assert(dispatch);
 for(const [texto,type,media,configured,expected] of [[null,'AUDIO','audio',true,'QUEUE'],['Quero orçamento','TEXT',null,false,'QUEUE'],[null,'IMAGE','image',true,'EXECUTOR'],['20 coletes','TEXT',null,true,'EXECUTOR']]){
  let executions=0,queues=0;
  const context={atendimentoIaAtivo:true,texto,type,mediaId:media,message:{type:type.toLowerCase()},thread:{id:'t'},inserted:{rows:[{id:'incoming'}]},waId:'test',phoneNumberId:null,db:{},
   capturarListaJogadores:async()=>({capturada:false}),somenteListaJogadores:()=>false,metaWhatsappConfigured:()=>configured,
   executarRespostaPublicada:async args=>{executions++;assert.equal(args.texto,texto||'[ANEXO RECEBIDO]')},
   encaminharFalhaFluxoParaEquipe:async(_db,t,m)=>{queues++;assert.equal(t,'t');assert.equal(m,'incoming')}
  };
  const api=compile('async function run(){'+dispatch.getText(file)+'}\nexports.run=run;',context);await api.run();
  assert.equal(executions,expected==='EXECUTOR'?1:0);assert.equal(queues,expected==='QUEUE'?1:0);checks+=2;
 }
 const rules={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/public-quote-rules.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:rules});
 const catalog=[{id:'p',nome:'Camisa dupla face',preco:90,ativo:true,unidade:'UND',tamanho:'P ao GG',automacao_ativa:true}];
 for(const [nome,sobrenome] of [['João',"D'Ávila"],['Ana','Souza'],['José','Silva'],['Maria','Conceição']]){
  assert.equal(rules.validarPedidoLink({nome,sobrenome,telefone:'71999999999',itens:[{produto_id:'p',quantidade:12}]},catalog).nome,nome+' '+sobrenome);checks++;
 }
 for(const nome of ['<script>','12','']){assert.throws(()=>rules.validarPedidoLink({nome,sobrenome:'Teste',telefone:'71999999999',itens:[{produto_id:'p',quantidade:12}]},catalog));checks++;}
 console.log(JSON.stringify({ok:true,checks,actualWebhookAst:true,realMessages:0,productionWrites:0}));
})().catch(e=>{console.error(e);process.exitCode=1});
