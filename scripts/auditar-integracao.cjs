const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
function moduleTS(file,mocks={}){const out={};const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(js.diagnostics.length,0);vm.runInNewContext(js.outputText,{exports:out,require:id=>{if(id in mocks)return mocks[id];throw Error('Unexpected '+id)},console,Date,Set,Map,process:{env:{}},Response});return out;}
(async()=>{
 let checks=0;const check=(a,b)=>{assert.equal(a,b);checks++};
 const db=new PGlite();await db.exec(`
 CREATE TABLE whatsapp_threads(id text PRIMARY KEY,ativo boolean,modo_atendimento text,aguardando_humano boolean,status_atendimento text,motivo_humano text,erro_ia text,atualizado_em timestamptz);
 CREATE TABLE whatsapp_thread_mensagens(id text PRIMARY KEY,thread_id text,direcao text,excluido_em timestamptz,criado_em timestamptz);
 CREATE TABLE whatsapp_etiquetas(id serial PRIMARY KEY,nome text UNIQUE,cor text,ativo boolean);
 CREATE TABLE whatsapp_thread_etiquetas(thread_id text,etiqueta_id integer,UNIQUE(thread_id,etiqueta_id));
 INSERT INTO whatsapp_threads VALUES('t',true,'IA',false,'ABERTO',null,null,now());
 INSERT INTO whatsapp_thread_mensagens VALUES('old','t','ENTRADA',null,now()-interval '1 minute'),('new','t','ENTRADA',null,now());`);
 const helper=moduleTS('lib/whatsapp-flow-failure.ts');
 check(await helper.encaminharFalhaFluxoParaEquipe(db,'t','old','API de IA: cota indisponível'),false);
 check(await helper.encaminharFalhaFluxoParaEquipe(db,'t','new','Conversa mudou; execução interrompida'),false);
 check(await helper.encaminharFalhaFluxoParaEquipe(db,'t','new','API de IA: cota indisponível'),true);
 let t=(await db.query("SELECT * FROM whatsapp_threads WHERE id='t'")).rows[0];check(t.modo_atendimento,'AGUARDANDO');check(t.aguardando_humano,true);check(t.status_atendimento,'AGUARDANDO_HUMANO');
 check((await db.query('SELECT count(*) FROM whatsapp_thread_etiquetas')).rows[0].count,1);
 check(await helper.encaminharFalhaFluxoParaEquipe(db,'t','new','Outra falha'),false);
 await db.query("UPDATE whatsapp_threads SET modo_atendimento='HUMANO',aguardando_humano=false");
 check(await helper.encaminharFalhaFluxoParaEquipe(db,'t','new','Falha'),false);
 check((await db.query('SELECT count(*) FROM whatsapp_thread_mensagens')).rows[0].count,2);
 await db.query("UPDATE whatsapp_threads SET modo_atendimento='IA',aguardando_humano=false");
 await db.query("INSERT INTO whatsapp_thread_mensagens VALUES('answer','t','SAIDA',null,now()+interval '1 second')");
 check(await helper.encaminharFalhaFluxoParaEquipe(db,'t','new','Falha antiga',true),false);
 await db.close();
 const retired=moduleTS('lib/whatsapp-recovery.ts',{'@/lib/db':{db:{query:()=>{throw Error('Unexpected DB access')}}}});check((await retired.recuperarConversasParadasPorFluxoAntigo()).mensagensEnviadas,0);
 const subs=moduleTS('lib/whatsapp-meta-subscriptions.ts');check(subs.aplicativosWhatsappInscritos({data:[{whatsapp_business_api_data:{id:'123',name:'App'}},{id:'456',name:'Legacy'},{name:'invalid'}]}).length,2);
 check(subs.aplicativosWhatsappInscritos({data:{}}).length,0);
 // Run the actual reconciler against PostgreSQL, keeping only provider/file IO fake.
 const pg=new PGlite();await pg.exec(`
 CREATE TABLE whatsapp_configuracao(id int,automacao_ativa boolean,ia_24h boolean,fluxo_ia_ativo boolean);INSERT INTO whatsapp_configuracao VALUES(1,true,true,true);
 CREATE TABLE processos(id text PRIMARY KEY,fase text,status text,ativo boolean,numero int,valor_pago numeric,status_financeiro text,valor_total numeric,criado_em timestamptz,atualizado_em timestamptz);
 CREATE TABLE whatsapp_threads(id text PRIMARY KEY,processo_id text,ativo boolean,modo_atendimento text,aguardando_humano boolean,etapa_etiqueta_manual boolean,atualizado_em timestamptz);
 CREATE TABLE whatsapp_thread_mensagens(id uuid PRIMARY KEY,thread_id text,direcao text,tipo text,criado_em timestamptz,excluido_em timestamptz,meta_message_id text,status text,raw_json jsonb,nome_arquivo text,media_id text,media_path text,mime_type text,texto text);
 CREATE TABLE whatsapp_etiquetas(id serial PRIMARY KEY,nome text);CREATE TABLE whatsapp_thread_etiquetas(thread_id text,etiqueta_id int);
 CREATE TABLE pagamentos(processo_id text,comprovante_path text);
 CREATE TABLE whatsapp_arquivos_classificados(conversa_id text,mensagem_id uuid,processo_id text,tipo text,nome_arquivo text,mime_type text,arquivo_path text,legenda text,classificacao_origem text,confianca numeric,anexado_automaticamente boolean);
 INSERT INTO processos VALUES('p','VENDA','DIGITACAO',true,1,0,'PENDENTE',575,now()-interval '10 days',now());
 INSERT INTO whatsapp_threads VALUES('t','p',true,'AGUARDANDO',false,false,now());
 INSERT INTO whatsapp_thread_mensagens VALUES('00000000-0000-0000-0000-000000000001','t','ENTRADA','IMAGE',now(),null,null,null,'{}','foto.png','expired',null,'image/png',null),
 ('00000000-0000-0000-0000-000000000002','t','ENTRADA','IMAGE',now(),null,null,null,'{}','foto2.png','available','/fixture/image.png','image/png',null),
 ('00000000-0000-0000-0000-000000000003','t','ENTRADA','IMAGE',now(),null,null,null,'{}','foto3.png','network',null,'image/png',null);`);
 let downloads=0,vision=0,labels=[];
 const stage=moduleTS('lib/order-stage-names.ts');
 const reconciliation=moduleTS('lib/whatsapp-reconcile.ts',{
  '@/lib/db':{db:pg},'@/lib/order-stage-names':stage,
  '@/lib/meta-whatsapp-media':{baixarMidiaWhatsapp:async id=>{downloads++;throw Error(id==='expired'?'Unsupported get request. Object does not exist':'Network timeout')}},
  '@/lib/whatsapp-automation':{classificarArquivoWhatsapp:()=>({tipo:'OUTRO',confianca:60,motivo:'Imagem'})},
  '@/lib/whatsapp-payment-vision':{classificarImagemPagamentoWhatsapp:async()=>{vision++;return {pagamento:true,confianca:99,motivo:'Imagem analisada',valor:400}}},
  '@/lib/whatsapp-label-flow':{garantirEtiquetasComerciaisWhatsapp:async()=>{},definirEtiquetaEtapaWhatsapp:async(_,name)=>labels.push(name)}
 });
 await reconciliation.reconciliarWhatsappOperacao({force:true});check(downloads,2);check(vision,1);check(labels[0],'DIGITAÇÃO');
 await reconciliation.reconciliarWhatsappOperacao({force:true});check(downloads,2);check(vision,1);
 check((await pg.query('SELECT count(*) FROM whatsapp_arquivos_classificados')).rows[0].count,1);
 check((await pg.query('SELECT count(*) FROM pagamentos')).rows[0].count,0);
 check((await pg.query("SELECT resultado FROM whatsapp_midia_revisoes WHERE mensagem_id='00000000-0000-0000-0000-000000000001'")).rows[0].resultado,'MIDIA_INDISPONIVEL');
 await pg.query("UPDATE whatsapp_midia_revisoes SET revisado_em=now()-interval '7 hours' WHERE resultado='ERRO_TEMPORARIO'");
 await reconciliation.reconciliarWhatsappOperacao({force:true});check(downloads,3);check(vision,1);
 for(const [status,label] of [['PRENSA','EM PRODUÇÃO'],['LAYOUT_APROVACAO','LAYOUT EM DESENVOLVIMENTO'],['ENTREGUE','MATERIAL ENTREGUE'],['CANCELADA','CANCELADO']]){
  await pg.query('UPDATE processos SET status=$1',[status]);await reconciliation.reconciliarWhatsappOperacao({force:true});check(labels.at(-1),label);
 }
 check((await pg.query('SELECT count(*) FROM whatsapp_thread_mensagens')).rows[0].count,3);
 await pg.exec(`ALTER TABLE whatsapp_configuracao ADD COLUMN followups_ativos boolean DEFAULT false;
 ALTER TABLE whatsapp_threads ADD COLUMN status_atendimento text;ALTER TABLE whatsapp_threads ADD COLUMN erro_ia text;
 CREATE TABLE whatsapp_fluxos(id int,publicado jsonb,publicado_em timestamptz);
 CREATE TABLE whatsapp_fluxo_estados_experimentais(thread_id text,bloco_atual text,versao_publicada_em timestamptz);`);
 const snapshot=JSON.parse(fs.readFileSync('scripts/fixtures/fluxo-publicado-auditoria-20261110.json')).fluxo;
 await pg.query('INSERT INTO whatsapp_fluxos VALUES(1,$1,$2)',[snapshot.publicado,snapshot.publicado_em]);
 let authenticated=true,connections=0;
 const pureCache={};function pure(n){if(pureCache[n])return pureCache[n];return pureCache[n]=moduleTS('lib/'+n+'.ts',new Proxy({},{get:(_,id)=>pure(id.slice(6)),has:()=>true}));}
 const operational=moduleTS('app/api/whatsapp/fluxo/auditoria-operacional/route.ts',{
 '@/lib/auth':{getSession:async()=>authenticated?{userId:'test'}:null},
 '@/lib/db':{db:{query:(s,a)=>pg.query(s,a),connect:async()=>{connections++;return {query:(s,a)=>pg.query(s,a),release(){}}}}},
 '@/lib/whatsapp-flow-failure':helper,
 '@/lib/whatsapp-flow-audit':pure('whatsapp-flow-audit'),
 '@/lib/whatsapp-published-response-plan':pure('whatsapp-published-response-plan')
 });
 let response=await operational.GET(),body=await response.json();check(response.status,200);check(body.ok,true);check(body.conversas.ativas,1);check(body.grafo.problemas.length,0);check(body.atendimentoHumano.every(x=>x.ok),true);
 response=await operational.POST(new Request('https://erp.test/audit',{method:'POST',body:JSON.stringify({acao:'encaminhar-falhas-pendentes'})}));check(response.status,200);check((await response.json()).encaminhadas,0);
 response=await operational.POST(new Request('https://erp.test/audit',{method:'POST',body:'{}'}));check(response.status,400);
 authenticated=false;response=await operational.GET();check(response.status,401);check(connections,1);
 check((await pg.query('SELECT count(*) FROM whatsapp_thread_mensagens')).rows[0].count,3);
 await pg.close();
 console.log(JSON.stringify({ok:true,checks,actualPostgres:true,realMessages:0,productionWrites:0}));
})().catch(e=>{console.error(e);process.exitCode=1});
