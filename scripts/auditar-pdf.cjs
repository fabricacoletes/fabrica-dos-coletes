const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),ts=require('typescript'),{PGlite}=require('@electric-sql/pglite');
const load=(file,mocks={})=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(id in mocks)return mocks[id];throw Error('Unexpected '+id)},Set,Map,Date,console});return exports};
(async()=>{
const pg=new PGlite();let links=0,stale=false;
await pg.exec(`CREATE TABLE whatsapp_threads(id text,cliente_id text,processo_id text,dados_coletados jsonb,atualizado_em timestamptz);
 CREATE TABLE whatsapp_thread_mensagens(id text,thread_id text,direcao text,excluido_em timestamptz,criado_em timestamptz,texto text,raw_json jsonb,status text,meta_message_id text);
 CREATE TABLE clientes(id text,nome text,ativo boolean);
 CREATE TABLE produtos(id text,codigo text,nome text,preco numeric,ativo boolean,unidade text,tamanho text);
 CREATE TABLE produto_automacoes(produto_id text,uso_interno boolean,adicional_xg_xgg boolean,ativo boolean);
 CREATE TABLE processos(id text DEFAULT gen_random_uuid(),numero int,fase text,cliente_id text,vendedor_id text,equipe_empresa text,origem text,status text,observacoes text,valor_total numeric,desconto_total numeric,reposicao boolean,ativo boolean,atualizado_em timestamptz);
 CREATE TABLE processo_itens(id serial,processo_id text,produto_id text,descricao text,quantidade numeric,valor_unitario numeric,desconto numeric,subtotal numeric);
 CREATE TABLE processo_historico(processo_id text,tipo_evento text,descricao text,dados_novos jsonb);
 INSERT INTO clientes VALUES('client','Cliente Teste',true);
 INSERT INTO produtos VALUES('product','01','Colete dupla face sublimação total',28.75,true,'UND','P ao GG');
 INSERT INTO produto_automacoes VALUES('product',false,true,true);`);
const data=load('lib/whatsapp-published-budget-data.ts'),products=load('lib/whatsapp-published-budget-products.ts');
const {fluxo:snap}=JSON.parse(fs.readFileSync('scripts/fixtures/fluxo-publicado-auditoria-20261110.json'));
const flow={...snap.publicado,publicado_em:snap.publicado_em};
const dados={nome_cliente:'Cliente Teste',equipe_empresa:'Equipe Teste',itens_orcamento:[{categoria:'COLETE',descricao:'Coletes',modelo:'DUPLA_FACE',quantidade:20,tamanhos:''}],__coleta_publicada:{versao:flow.publicado_em}};
const no=flow.nodes.find(n=>n.id==='confirmar-dados-orcamento');
const question=d=>no.text.replace('{resumo_do_orcamento}',data.resumirDadosPublicados(d).resumo)+'\n\n'+no.choices.join('\n');
await pg.query("INSERT INTO whatsapp_threads VALUES('t','client',null,$1,now())",[dados]);
await pg.query("INSERT INTO whatsapp_thread_mensagens VALUES('out','t','SAIDA',null,now(),$1,$2,'FALHA','meta')",[question(dados),{origem:'FLUXO_PUBLICADO_ESTRITO',bloco:no.id,publicado_em:flow.publicado_em}]);
await pg.query("INSERT INTO whatsapp_thread_mensagens VALUES('clarify','t','SAIDA',null,now()+interval '1 second','Repetição da pergunta',$1,'ENVIADA','clarification')",[{origem:'ESCLARECIMENTO_IA'}]);
const api=load('lib/whatsapp-published-budget-pdf.ts',{
 '@/lib/whatsapp-published-budget-data':data,'@/lib/whatsapp-published-budget-products':products,
 '@/lib/whatsapp-order-links':{ensureWhatsappOrderLinksSchema:async()=>{},registrarVinculoPedido:async()=>{links++}}
});
const args={threadId:'t',mensagemId:'incoming',fluxo:flow,validarAtualidade:async()=>{if(stale)throw Error('Conversa mudou')}};let checks=0;
await assert.rejects(()=>api.prepararOrcamentoPdfPublicado(pg,args),/confirmação/);checks++;
await pg.query("UPDATE whatsapp_thread_mensagens SET status='ENVIADA'");
stale=true;await assert.rejects(()=>api.prepararOrcamentoPdfPublicado(pg,args),/mudou/);checks++;
assert.equal((await pg.query('SELECT count(*) FROM processos')).rows[0].count,0);checks++;
stale=false;const first=await api.prepararOrcamentoPdfPublicado(pg,args);assert(first.processoId);checks++;
assert.equal((await pg.query('SELECT valor_total FROM processos')).rows[0].valor_total,'575');checks++;
assert.equal((await pg.query('SELECT quantidade FROM processo_itens')).rows[0].quantidade,'20');checks++;
const retry=await api.prepararOrcamentoPdfPublicado(pg,args);assert.equal(retry.processoId,first.processoId);checks++;
assert.equal((await pg.query('SELECT count(*) FROM processos')).rows[0].count,1);checks++;
// Changing data without a new published confirmation cannot overwrite the order.
const changed=JSON.parse(JSON.stringify(dados));changed.itens_orcamento[0].quantidade=30;
await pg.query('UPDATE whatsapp_threads SET dados_coletados=$1',[changed]);
await assert.rejects(()=>api.prepararOrcamentoPdfPublicado(pg,args),/confirmação/);checks++;
assert.equal((await pg.query('SELECT valor_total FROM processos')).rows[0].valor_total,'575');checks++;
assert.equal((await pg.query('SELECT quantidade FROM processo_itens')).rows[0].quantidade,'20');checks++;
await pg.query('UPDATE whatsapp_threads SET dados_coletados=$1',[dados]);await pg.query("UPDATE processos SET fase='VENDA'");
await assert.rejects(()=>api.prepararOrcamentoPdfPublicado(pg,args),/não pode ser alterado/);checks++;
assert.equal((await pg.query('SELECT count(*) FROM processos')).rows[0].count,1);checks++;
await pg.close();console.log(JSON.stringify({ok:true,checks,actualPostgres:true,realMessages:0,productionWrites:0}));
})().catch(e=>{console.error(e);process.exitCode=1});
