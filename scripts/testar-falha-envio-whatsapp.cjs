const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
const compile=(s,file)=>ts.transpileModule(s,{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(file,mocks,globals={}){
 const exports={};vm.runInNewContext(compile(fs.readFileSync(file,'utf8'),file),{exports,require:id=>{assert.ok(id in mocks,id);return mocks[id]},URL,AbortSignal,console,...globals});return exports;
}
function tela(fetch,extra={}){
 const s=fs.readFileSync('app/whatsapp/page.tsx','utf8'),ast=ts.createSourceFile('page.tsx',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let node;const visit=n=>{if(ts.isFunctionDeclaration(n)&&n.name?.text==='enviar')node=n;ts.forEachChild(n,visit)};visit(ast);assert.ok(node);
 const state={draft:'Olá, tudo bem?',reply:null,sending:false,error:null,refresh:0,listRefresh:0,retomada:0};
 const globals={exports:{},texto:state.draft,selecionada:{id:'conversa'},enviando:false,anexando:false,gravando:false,imagemColada:null,
  envioTextoRef:{current:false},envioArquivoRef:{current:false},conversaAtualRetomada:{current:'conversa'},respondendo:null,
  setEnviando:v=>state.sending=v,setErroEnvio:v=>state.error=v,setTexto:v=>state.draft=typeof v==='function'?v(state.draft):v,
  setRespondendo:v=>state.reply=typeof v==='function'?v(state.reply):v,enviosAguardandoStatus:{current:new Map()},fetch,AbortSignal,
  abrir:async()=>{state.refresh++},carregarConversas:async()=>{state.listRefresh++},abrirModalRetomada:()=>state.retomada++,
  alert:()=>{throw Error('Envio não deve bloquear o finally com alert')},...extra};
 vm.runInNewContext(compile(node.getText(ast)+'\nexports.enviar=enviar;','enviar.ts'),globals);
 return {state,globals,run:()=>globals.exports.enviar({preventDefault(){}})};
}
(async()=>{
 let calls=0,agents=0,options,logs=[];
 const transport=load('lib/meta-whatsapp-http.ts',{undici:{Agent:class{constructor(v){agents++;options=v}}}},{
  console:{warn:(...v)=>logs.push(v.join(' '))},fetch:async(url,init)=>{calls++;assert.equal(init.method,'POST');assert.ok(init.signal);assert.ok(init.dispatcher);throw Object.assign(Error('fetch failed SECRET_BODY'),{cause:{code:'ETIMEDOUT'}})}
 });
 await assert.rejects(transport.metaGraphFetch('https://graph.facebook.com/v23.0/id/messages',{method:'POST',body:'SECRET_BODY',headers:{Authorization:'SECRET_TOKEN'}}),e=>e.status===503&&e.envio_incerto===true&&!e.message.includes('fetch failed'));
 assert.equal(calls,1,'POST incerto não pode ser repetido');assert.equal(agents,1);assert.equal(options.connect.family,4);assert.equal(options.connect.timeout,10000);assert.equal(options.connect.rejectUnauthorized,undefined);
 assert.ok(!logs.join().includes('SECRET_'),'diagnóstico não deve conter credenciais ou mensagem');
 await assert.rejects(transport.metaGraphFetch('https://outro.example/messages',{method:'POST'}));assert.equal(calls,1);

 let n=0;const failed=tela(async()=>{n++;throw Error('network')});await failed.run();assert.equal(n,1);assert.equal(failed.state.sending,false);assert.equal(failed.globals.envioTextoRef.current,false);assert.equal(failed.state.draft,'Olá, tudo bem?');assert.match(failed.state.error.texto,/Seu texto foi mantido/);
 const rejected=tela(async()=>({ok:false,json:async()=>({erro:'Falha temporária',envio_incerto:true})}));await rejected.run();assert.equal(rejected.state.draft,'Olá, tudo bem?');assert.equal(rejected.state.error.texto,'Falha temporária');assert.equal(rejected.state.sending,false);
 const windowExpired=tela(async()=>({ok:false,json:async()=>({codigo:131047,mensagem_id:'falha'})}));await windowExpired.run();assert.equal(windowExpired.state.retomada,1);assert.equal(windowExpired.state.sending,false);
 const success=()=>({ok:true,json:async()=>({ok:true,mensagem:{id:'mensagem'}})});
 const refreshFailed=tela(async()=>success(),{abrir:async()=>{throw Error('refresh')}});await refreshFailed.run();assert.equal(refreshFailed.state.draft,'');assert.match(refreshFailed.state.error.texto,/Mensagem enviada/);assert.equal(refreshFailed.state.sending,false);
 const confirmed=tela(async()=>({ok:false,json:async()=>({envio_confirmado:true,erro:'Confirmada pela Meta; histórico indisponível'})}));await confirmed.run();assert.equal(confirmed.state.draft,'');assert.equal(confirmed.state.sending,false);
 let release,requests=0;const gate=new Promise(r=>release=r);const duplicate=tela(async()=>{requests++;await gate;return success()});const first=duplicate.run(),second=duplicate.run();assert.equal(requests,1);release();await Promise.all([first,second]);assert.equal(duplicate.state.draft,'');assert.equal(duplicate.state.sending,false);
 let unlock;const waiting=new Promise(r=>unlock=r);const switched=tela(async()=>{await waiting;return success()});const pending=switched.run();switched.globals.conversaAtualRetomada.current='outra';switched.state.draft='Novo rascunho';unlock();await pending;assert.equal(switched.state.draft,'Novo rascunho');assert.equal(switched.state.refresh,0);assert.equal(switched.state.listRefresh,1);
 const invalid=tela(async()=>({ok:true,json:async()=>{throw Error('invalid body')}}));await invalid.run();assert.equal(invalid.state.draft,'Olá, tudo bem?');assert.ok(invalid.state.error);assert.equal(invalid.state.sending,false);

 let writes=0,sends=0,mode='network';
 const route=load('app/api/whatsapp/conversas/[id]/mensagens/route.ts',{
  '@/lib/auth':{getSession:async()=>({userId:'vendedor',nome:'Teste'})},'@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:async()=>{}},
  '@/lib/whatsapp-ownership':{ensureWhatsappOwnershipSchema:async()=>{},assumirParaEnvio:async()=>{}},
  '@/lib/whatsapp-unread':{ultimaEntradaParaLeitura:async()=>null,marcarConversaLidaAte:async()=>{}},
  '@/lib/private-file-storage':{readStoredFile:async()=>Buffer.from('')},'@/lib/whatsapp-auto-reply':{montarRespostaPorComando:async()=>null},
  '@/lib/db':{db:{query:async sql=>{if(sql.includes('SELECT t.wa_id'))return {rowCount:1,rows:[{wa_id:'fixture',cliente_ativo:true}]};writes++;throw Error('database write failed')}}},
  '@/lib/meta-whatsapp':{enviarTextoWhatsapp:async()=>{sends++;if(mode==='network')throw Object.assign(Error('Conexão indisponível'),{status:503,envio_incerto:true});if(mode==='no-id')return {messages:[]};return {messages:[{id:'wamid.fixture'}]}}}
 },{console:{warn(){}},Response});
 const request=()=>({json:async()=>({texto:'Mensagem fictícia'})}),ctx={params:Promise.resolve({id:'conversa'})};
 let response=await route.POST(request(),ctx),data=await response.json();assert.equal(response.status,503);assert.equal(data.envio_incerto,true);assert.equal(writes,0);assert.equal(sends,1);
 mode='no-id';response=await route.POST(request(),ctx);data=await response.json();assert.equal(response.status,503);assert.equal(data.envio_incerto,true);assert.equal(writes,0);assert.equal(sends,2);
 mode='confirmed';response=await route.POST(request(),ctx);data=await response.json();assert.equal(response.status,503);assert.equal(data.envio_confirmado,true);assert.equal(writes,1);assert.equal(sends,3);
 console.log('PASS: transporte IPv4, timeout e logs sem segredos; sem repetição automática; clique duplo bloqueado; rascunho preservado; erro inline libera botão; confirmação não vira falha por refresh/DB; troca de conversa preservada. Nenhuma rede, mensagem ou banco real.');
})().catch(e=>{console.error(e);process.exitCode=1});
