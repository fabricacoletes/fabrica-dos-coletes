const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto'),ts=require('typescript');
function load(path,mocks={}){const r=ts.transpileModule(fs.readFileSync(path,'utf8'),{fileName:path,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(r.diagnostics.length,0);const exports={};vm.runInNewContext(r.outputText,{exports,require:id=>{assert.ok(id in mocks,id);return mocks[id]},Response,console});return exports;}
(async()=>{
 let db,close;
 if(process.env.NAME_TEST_PGLITE==='1'){
  const {PGlite}=require('@electric-sql/pglite');db=new PGlite();close=()=>db.close();
 }else{
  assert.equal(process.env.PGDATABASE,'homologacao_ci','Use apenas o PostgreSQL isolado de CI.');
  const {Client}=require('pg');db=new Client();await db.connect();
  await db.query('CREATE SCHEMA quote_contact_name_test');await db.query('SET search_path TO quote_contact_name_test');
  close=async()=>{await db.query('SET search_path TO public');await db.query('DROP SCHEMA quote_contact_name_test CASCADE');await db.end();};
 }
 try{
  const setup=sql=>db.exec?db.exec(sql):db.query(sql);
  await setup(`CREATE TABLE clientes(id text PRIMARY KEY,nome text,ativo boolean DEFAULT true,atualizado_em timestamptz);
   CREATE TABLE vendedores(id text PRIMARY KEY,ativo boolean DEFAULT true);
   CREATE TABLE processos(id text PRIMARY KEY DEFAULT gen_random_uuid()::text,numero int,fase text,cliente_id text,vendedor_id text,equipe_empresa text,origem text,prazo_dias_uteis int,status text,observacoes text,valor_total numeric,desconto_total numeric,desconto_tipo text,desconto_valor numeric,ativo boolean);
   CREATE TABLE processo_itens(processo_id text,produto_id text,descricao text,quantidade numeric,valor_unitario numeric,desconto numeric,subtotal numeric);
   CREATE TABLE processo_historico(processo_id text,tipo_evento text,descricao text,usuario_id text,dados_novos jsonb);
   CREATE TABLE whatsapp_threads(id text PRIMARY KEY,cliente_id text,processo_id text,nome text,dados_coletados jsonb,ativo boolean DEFAULT true,atualizado_em timestamptz);
   CREATE TABLE whatsapp_thread_processos(thread_id text,processo_id text,solicitacao_id text,solicitacao_hash text,UNIQUE(thread_id,solicitacao_id));
   INSERT INTO clientes(id,nome) VALUES('client','Nome Antigo'),('other','Outro Cliente');
   INSERT INTO vendedores(id) VALUES('seller');
   INSERT INTO whatsapp_threads(id,cliente_id,nome,dados_coletados) VALUES('thread','client','Nome Antigo','{"nome_cliente":"Nome Antigo"}');`);
  const nomes=load('lib/commercial-name.ts'),calculo=load('lib/quote-discount.ts');
  let authorized=true,failAfterName=false;
  const client={query:async(sql,args)=>{if(failAfterName&&sql.includes('INSERT INTO processo_historico'))throw Error('Falha de persistência simulada');return db.query(sql,args);},release(){}};
  const api=load('app/api/orcamentos/route.ts',{
   'node:crypto':crypto,'@/lib/db':{db:{query:(...args)=>db.query(...args),connect:async()=>client}},
   '@/lib/auth':{getSession:async()=>authorized?{userId:'seller'}:null},
   '@/lib/commercial-name':nomes,'@/lib/quote-discount':calculo,
   '@/lib/ensure-quote-discount-schema':{ensureQuoteDiscountSchema:async()=>{}},
   '@/lib/ensure-commercial-names':{},'@/lib/vendedor-comercial':{vendedorComercialSql:()=> 'true'},
   '@/lib/quote-status-sync':{sincronizarEtiquetaOrcamento:async()=>{}},
   '@/lib/whatsapp-order-links':{ensureWhatsappOrderLinksSchema:async()=>{},selecionarPedidoConversa:async(c,thread,id,user,anterior,request)=>{
    await c.query('INSERT INTO whatsapp_thread_processos(thread_id,processo_id,solicitacao_id) VALUES($1,$2,$3)',[thread,id,request]);
    // A seleção de pedido restaura o contexto, antes da atualização do nome pelo POST.
    await c.query('UPDATE whatsapp_threads SET processo_id=$2,dados_coletados=$3::jsonb WHERE id=$1',[thread,id,JSON.stringify({produto:'Colete',nome_cliente:'Contexto Anterior'})]);
   }}
  });
  const body={cliente_id:'client',cliente_nome:'  DJALMA   DIAS  ',vendedor_id:'seller',itens:[{produto_id:'product',descricao:'Colete',quantidade:2,valor_unitario:65}],prazo_dias_uteis:10,whatsapp_thread_id:'thread',novo_orcamento:true,processo_anterior_id:null,solicitacao_id:'00000000-0000-4000-8000-000000000001'};
  const post=async(b=body)=>{const r=await api.POST({json:async()=>b});return {status:r.status,data:await r.json()};};
  const state=async()=>({cliente:(await db.query("SELECT nome FROM clientes WHERE id='client'")).rows[0].nome,thread:(await db.query("SELECT nome,dados_coletados,processo_id FROM whatsapp_threads WHERE id='thread'")).rows[0],count:(await db.query('SELECT count(*)::int AS n FROM processos')).rows[0].n});
  authorized=false;assert.equal((await post()).status,401);assert.equal((await state()).count,0);authorized=true;
  for(const nome of ['', '   ', '123', 'A'.repeat(101),null]){assert.equal((await post({...body,cliente_nome:nome})).status,400);assert.equal((await state()).cliente,'Nome Antigo');}
  assert.equal((await post({...body,cliente_id:'other'})).status,400);assert.equal((await state()).count,0);
  let result=await post();assert.equal(result.status,201);let saved=await state();assert.equal(saved.cliente,'Djalma Dias');assert.equal(saved.thread.nome,'Djalma Dias');assert.equal(saved.thread.dados_coletados.nome_cliente,'Djalma Dias');assert.equal(saved.thread.dados_coletados.produto,'Colete');assert.equal(saved.count,1);assert.equal(saved.thread.processo_id,result.data.id);
  result=await post();assert.equal(result.status,200);assert.equal(result.data.existente,true);assert.equal((await state()).count,1);
  // Uma repetição antiga não deve desfazer edição posterior nem criar outro orçamento.
  await db.query("UPDATE clientes SET nome='Nome Posterior' WHERE id='client'");await db.query("UPDATE whatsapp_threads SET nome='Nome Posterior' WHERE id='thread'");
  assert.equal((await post()).status,200);assert.equal((await state()).cliente,'Nome Posterior');
  result=await post({...body,cliente_nome:'Outro Nome'});assert.equal(result.status,400);assert.equal((await state()).cliente,'Nome Posterior');assert.equal((await state()).count,1);
  // Falha após a mudança de nome reverte cadastro, contato, contexto e orçamento.
  failAfterName=true;result=await post({...body,solicitacao_id:'00000000-0000-4000-8000-000000000002',processo_anterior_id:saved.thread.processo_id,cliente_nome:'Maria Silva'});assert.equal(result.status,400);saved=await state();assert.equal(saved.cliente,'Nome Posterior');assert.equal(saved.thread.nome,'Nome Posterior');assert.equal(saved.thread.dados_coletados.nome_cliente,'Djalma Dias');assert.equal(saved.count,1);failAfterName=false;
  assert.equal((await db.query("SELECT nome FROM clientes WHERE id='other'")).rows[0].nome,'Outro Cliente');
  // Formulários anteriores sem o campo de nome continuam criando sem renomear.
  const legacy={...body,solicitacao_id:'00000000-0000-4000-8000-000000000003',processo_anterior_id:saved.thread.processo_id};delete legacy.cliente_nome;
  assert.equal((await post(legacy)).status,201);assert.equal((await state()).cliente,'Nome Posterior');
  console.log('PASS: nome do novo orçamento atualiza cadastro, contato e contexto de forma atômica; validação, autenticação, cliente vinculado, repetição sem duplicidade e rollback preservados. Sem mensagens ou banco de produção.');
 }finally{await close();}
})().catch(e=>{console.error(e);process.exit(1)});
