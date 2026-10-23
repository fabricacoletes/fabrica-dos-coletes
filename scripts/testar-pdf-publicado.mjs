import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const root=process.env.STRICT_SOURCE_ROOT||'.';
let checks=0;
function ok(v){assert.ok(v);checks++;}
function load(name,mocks={},extra={}){
 const s=stripTypeScriptTypes(fs.readFileSync(`${root}/lib/${name}.ts`,'utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>`const {${n}}=mocks[${JSON.stringify(p)}];`).replace(/export /g,'');
 const ctx={mocks,Buffer,...extra};vm.createContext(ctx);vm.runInContext(s,ctx);return ctx;
}
const data=load('whatsapp-published-budget-data');
const products=load('whatsapp-published-budget-products');
const resolve=products.resolverItensPdfPublicado;
const item={categoria:'COLETE',descricao:'Coletes',modelo:'DUPLA_FACE',quantidade:15,tamanhos:'',variacao:'SUBLIMACAO_TOTAL'};
const catalog=[['1040','SEM PERSONALIZAÇÃO',35],['1050','PERSONALIZAÇÃO',50],['1060','SUBLIMAÇÃO TOTAL',65]].map(([codigo,sufixo,preco])=>({id:codigo,codigo,nome:'COLETE DUPLA FACE '+(codigo==='1060'?'':'COLORIDO ')+sufixo,preco,ativo:true,unidade:'UN',tamanho:'TAM. P AO GG',uso_interno:false,automacao_ativa:true}));
const version='2026-10-23T08:13:49.800Z';
const dados={nome_cliente:'Pessoa Teste',equipe_empresa:'Equipe Teste',itens_orcamento:[item],__coleta_publicada:{versao:version,fontes:[]}};
let result=resolve(dados,catalog);ok(result.total===975&&result.itens[0].produto_id==='1060'&&result.itens[0].quantidade===15);
for(const variacao of ['SEM_PERSONALIZACAO','PERSONALIZACAO']){assert.throws(()=>resolve({...dados,itens_orcamento:[{...item,variacao}]},catalog),/ATENDIMENTO_VARIACAO/);checks++;}
ok(resolve({...dados,itens_orcamento:[{...item,variacao:''}]},catalog).total===975);
for(const [changes,prods] of [[{variacao:''},catalog.filter(p=>p.codigo!=='1060')],[{tamanhos:'2 XG'},catalog],[{quantidade:0},catalog],[{},catalog.map(p=>({...p,ativo:false}))],[{},catalog.map(p=>({...p,uso_interno:true}))],[{},catalog.map(p=>({...p,automacao_ativa:false}))],[{},catalog.map(p=>({...p,preco:0}))],[{},[...catalog,catalog[2]]]]){
 assert.throws(()=>resolve({...dados,itens_orcamento:[{...item,...changes}]},prods));checks++;
}
const campo=(valor='',evidencia=valor)=>({valor,evidencia});
const raw={confianca:'ALTA',nome:campo(),equipe:campo(),itens:[{produto:campo('COLETE','coletes'),modelo:campo(),variacao:campo('SUBLIMACAO_TOTAL','sublimação total'),quantidade:{valor:null,evidencia:''},tamanhos:campo()}]};
const parcial=data.validarColetaPublicada(raw,['Quero coletes sublimação total'],true);
const alterado=data.aplicarAlteracaoPublicada(dados,parcial);ok(alterado.dados.itens_orcamento[0].variacao==='SUBLIMACAO_TOTAL'&&alterado.dados.itens_orcamento[0].quantidade===15&&alterado.resumo.includes('sublimação total'));
assert.throws(()=>data.validarColetaPublicada(raw,['Quero coletes sem personalização'],true));checks++;
const confirma={id:'confirmar-dados-orcamento',type:'ai',text:'Perfeito! Vou considerar:\n{resumo_do_orcamento}\n\nPosso seguir com seu orçamento?',choices:['Sim, pode gerar','Quero alterar']};
const fluxo={disponivel:true,problemas:[],publicado_em:version,nodes:[confirma,{id:'gerar-orcamento-pdf',type:'pdf'},{id:'enviar-orcamento-pronto',type:'ai',text:'Seu orçamento está pronto!'}],edges:[{id:'yes',from:confirma.id,to:'gerar-orcamento-pdf',sourceHandle:'Sim, pode gerar'},{id:'next',from:'gerar-orcamento-pdf',to:'enviar-orcamento-pronto',sourceHandle:'__default'}]};
const planner=load('whatsapp-published-response-plan',{'@/lib/whatsapp-published-budget-data':data});
const state={bloco_atual:confirma.id,aguardando_cliente:true};
for(const text of ['Sim, pode gerar','1']){const p=planner.planejarRespostaEstrita(fluxo,state,text,true);ok(p.seguro&&p.passos[0].tipo==='ORCAMENTO_PDF'&&p.passos[1].blocoId==='enviar-orcamento-pronto');}
for(const [f,s,text] of [[fluxo,state,'Pode ser'],[fluxo,state,'Quero alterar'],[{...fluxo,edges:[...fluxo.edges,{...fluxo.edges[1],id:'dup'}]},state,'Sim, pode gerar'],[{...fluxo,edges:fluxo.edges.map(e=>e.id==='next'?{...e,to:'missing'}:e)},state,'Sim, pode gerar'],[fluxo,{...state,aguardando_cliente:false},'Sim, pode gerar']])ok(!planner.planejarRespostaEstrita(f,s,text,true).seguro);
for(const categoria of ['COLETE','CAMISA','SHORT']){
 const modelo={...item,categoria,variacao:''};
 const produtos=catalog.map(p=>({...p,nome:p.nome.replace('COLETE',categoria)}));
 ok(resolve({...dados,itens_orcamento:[modelo]},produtos).total===975);
 assert.throws(()=>data.resumirDadosPublicados({...dados,itens_orcamento:[{...modelo,variacao:'SEM_PERSONALIZACAO'}]}),/ATENDIMENTO_VARIACAO/);checks++;
}
for(const [categoria,nome,preco] of [['COLETE','COLETE FACE ÚNICA SUBLIMAÇÃO COM ELÁSTICO TOTAL',35],['SHORT','SHORT SIMPLES SUBLIMAÇÃO TOTAL',50]]){
 const cadastro={...catalog[2],nome,preco};
 ok(resolve({...dados,itens_orcamento:[{...item,categoria,modelo:'FACE_UNICA',variacao:''}]},[cadastro]).total===15*preco);
 assert.throws(()=>resolve({...dados,itens_orcamento:[{...item,categoria,modelo:'DUPLA_FACE',variacao:''}]},[cadastro]));checks++;
}
const confirmation=confirma.text.replace('{resumo_do_orcamento}',data.resumirDadosPublicados(dados).resumo)+'\n\n'+confirma.choices.join('\n');
const outgoing={texto:confirmation,raw_json:{origem:'FLUXO_PUBLICADO_ESTRITO',bloco:confirma.id,publicado_em:version}};
const expected=result.itens;
async function prepare(options={}){
 const log=[];
 const client={query:async(sql,args=[])=>{
  log.push({sql,args});
  // concat_ws é variádica: PostgreSQL exige tipo explícito no parâmetro livre.
  if(sql.includes('observacoes=concat_ws')&&!sql.includes('$4::text'))throw Error('could not determine data type of parameter $4');
  if(sql.includes('SELECT cliente_id,processo_id'))return {rows:[{cliente_id:'client',processo_id:options.newQuote?null:'quote',dados_coletados:options.memory||dados}]};
  if(sql.includes('SELECT texto,raw_json'))return {rows:[options.outgoing||outgoing]};
  if(sql.includes('SELECT id,nome FROM clientes'))return {rows:[{id:'client',nome:options.wrongName?'Outro Teste':'Pessoa Teste'}]};
  if(sql.includes('FROM produtos p'))return {rows:options.catalog||catalog};
  if(sql.includes('SELECT * FROM processos'))return {rows:[{id:'quote',ativo:true,fase:'ORCAMENTO',cliente_id:'client',origem:'WHATSAPP',status:'EM_ABERTO',reposicao:false,desconto_total:0,valor_total:options.existing?975:0,equipe_empresa:'Equipe Teste',...options.process}]};
  if(sql.includes('SELECT produto_id,descricao'))return {rows:options.existing||[]};
  if(sql.includes('INSERT INTO processos('))return {rows:[{id:'new'}]};
  if(options.insertFail&&sql.includes('INSERT INTO processo_itens'))throw Error('Falha simulada');
  return {rows:[],rowCount:1};
 }};
 const module=load('whatsapp-published-budget-pdf',{'@/lib/whatsapp-published-budget-products':products,'@/lib/whatsapp-published-budget-data':data});
 try{return {value:await module.prepararOrcamentoPdfPublicado(client,{threadId:'thread',mensagemId:'entry',fluxo,validarAtualidade:async()=>{if(options.changed)throw Error('Publicação mudou');}}),log};}catch(error){return {error,log};}
}
result=await prepare();ok(result.value.processoId==='quote');ok(result.log.filter(x=>x.sql.includes('INSERT INTO processo_itens')).length===1);ok(result.log.at(-1).sql==='COMMIT');ok(!result.log.some(x=>/DELETE|UPDATE vendas|INSERT INTO pagamentos/.test(x.sql)));
result=await prepare({existing:expected});ok(result.value.processoId==='quote'&&!result.log.some(x=>x.sql.includes('INSERT INTO processo_itens')));
result=await prepare({newQuote:true});ok(result.value.processoId==='new'&&result.log.some(x=>x.sql.includes('INSERT INTO processos(')));
for(const options of [{wrongName:true},{memory:{...dados,__coleta_publicada:{versao:'2020-01-01'}}},{outgoing:{...outgoing,texto:'Dados antigos'}},{process:{fase:'VENDA'}},{process:{cliente_id:'other'}},{process:{origem:'SISTEMA'}},{process:{reposicao:true}},{process:{desconto_total:10}},{process:{valor_total:10}},{existing:[{...expected[0],quantidade:10}]},{insertFail:true},{changed:true},{catalog:catalog.map(p=>({...p,ativo:false}))}]){
 result=await prepare(options);ok(result.error&&result.log.at(-1).sql==='ROLLBACK'&&!result.log.some(x=>x.sql==='COMMIT'));
}
async function send(options={}){
 let sends=0,inserts=0,gates=0,renderings=0;
 const o={numero:3000,valor_total:975,equipe_empresa:'Equipe Teste',cliente_nome:'Pessoa Teste'};
 const rows=expected.map(i=>({...i,produto_nome:i.descricao}));
 const db={query:async(sql,args)=>{
  if(sql.includes('SELECT p.valor_total'))return {rows:[options.quoteChanged?{...o,valor_total:100}:o]};
  if(sql.includes('FROM processos p'))return {rows:[o]};
  if(sql.includes('FROM processo_itens'))return {rows};
  if(sql.includes('SELECT 1 FROM whatsapp_thread_mensagens')){
   // Há um PDF antigo com mesmo nome: apenas a chave da execução atual deduplica.
   assert.ok(sql.includes("raw_json->>'chave_execucao'"));return {rows:[],rowCount:options.repeated?1:0};
  }
  if(sql.includes('INSERT INTO whatsapp_thread_mensagens')){inserts++;assert.equal(args[4].origem,'FLUXO_PUBLICADO_ESTRITO');}
  return {rows:[],rowCount:1};
 }};
 const module=load('whatsapp-orcamento-pdf-send',{
  '@/lib/vendedor-comercial':{vendedorComercialSql:()=> 'true'},'@/lib/orcamento-filename':{nomeArquivoOrcamento:()=> 'Orcamento-3000.pdf'},'@/lib/db':{db},
  '@/lib/orcamento-pdf-renderer':{renderizarOrcamentoPdf:async()=>{renderings++;return {ok:true,arrayBuffer:async()=>Buffer.from(options.invalidPdf?'invalid':'%PDF-mock')};}},
  '@/lib/meta-whatsapp':{metaWhatsappConfigured:()=>true,enviarDocumentoWhatsapp:async(args)=>{
   assert.equal(args.options.automatico,true);await args.validarAntesEnvio();sends++;return options.providerBlocked?{messages:[]}:{messages:[{id:'confirmed'}]};
  }}
 });
 try{return {value:await module.enviarPdfOrcamentoConfirmado({processoId:'quote',threadId:'thread',waId:'mock',dadosConfirmados:{itens_orcamento:expected},chaveExecucao:'entry:gerar-orcamento-pdf',validarAntesEnvio:async()=>{gates++;if(options.disabled)throw Error('IA desligada');}}),sends,inserts,gates,renderings};}catch(error){return {error,sends,inserts,gates,renderings};}
}
result=await send();ok(result.value.enviado&&result.sends===1&&result.inserts===1&&result.gates>=2);
result=await send({repeated:true});ok(result.value.repetido&&result.sends===0&&result.inserts===0);
for(const options of [{providerBlocked:true},{invalidPdf:true},{disabled:true},{quoteChanged:true}]){result=await send(options);ok(result.error&&result.inserts===0);if(!options.providerBlocked)ok(result.sends===0);}
// Testa o envio Meta real com fetch simulado: mudança após upload nunca envia documento.
let networkCalls=[];let gates=0;
const meta=load('meta-whatsapp',{'@/lib/db':{db:{query:async()=>({rows:[{automacao_ativa:true,ia_24h:true}]})}}},{process:{env:{META_WHATSAPP_TOKEN:'mock',META_WHATSAPP_PHONE_NUMBER_ID:'mock',META_GRAPH_API_VERSION:'v24.0'}},fetch:async(url)=>{networkCalls.push(url);return {ok:true,json:async()=>({id:'upload',messages:[{id:'confirmed'}]})};},FormData,Blob,Uint8Array,console});
// A função de credenciais usa nomes próprios do projeto; stubs somente no contexto isolado.
vm.runInContext('metaCredenciais=()=>({phoneNumberId:"mock",isTestNumber:false,token:"mock",version:"v24.0"})',meta);
await assert.rejects(()=>meta.enviarDocumentoWhatsapp({waId:'mock',bytes:Buffer.from('%PDF-test'),filename:'test.pdf',options:{automatico:true},validarAntesEnvio:async()=>{if(++gates===2)throw Error('Conversa mudou após upload');}}));checks++;
ok(networkCalls.length===1&&networkCalls[0].endsWith('/media'));
console.log(JSON.stringify({pdfChecks:checks,productionWrites:0,realWhatsAppMessages:0,realOpenAICalls:0}));
const integration=String.raw`
const pdfFlow={disponivel:true,problemas:[],nodes:[
 {id:"confirmar-dados-orcamento",type:"ai",choices:["Sim, pode gerar","Quero alterar"]},
 {id:"gerar-orcamento-pdf",type:"pdf"},{id:"enviar-orcamento-pronto",type:"ai",text:"PDF confirmado; texto publicado."}
],edges:[{id:"yes",from:"confirmar-dados-orcamento",to:"gerar-orcamento-pdf",sourceHandle:"Sim, pode gerar"},
 {id:"next",from:"gerar-orcamento-pdf",to:"enviar-orcamento-pronto",sourceHandle:"__default"}]};
const pdfOptions={flow:pdfFlow,state:{bloco_atual:"confirmar-dados-orcamento",aguardando_cliente:true},text:"Sim, pode gerar",expectedText:"PDF confirmado; texto publicado."};
result=await runExecutor(pdfOptions);
ok(result.result.enviada&&result.saved===1&&result.sent===1);
ok(result.log.indexOf("ENVIAR_PDF")<result.log.findIndex(s=>s.includes("INSERT INTO whatsapp_thread_mensagens")));
for(const extra of [{pdfPrepareFail:true},{pdfSendFail:true},{changedVersion:true},{disabled:true}]){
 result=await runExecutor({...pdfOptions,...extra});ok(!result.result.enviada&&result.saved===0&&result.sent===0);
}
result=await runExecutor({...pdfOptions,text:"Talvez possa gerar",edgeId:"yes"});ok(!result.result.enviada&&!result.log.includes("PREPARAR_PDF"));
result=await runExecutor({...pdfOptions,pdfVariation:true});
ok(result.result.motivo==="AGUARDANDO ATENDIMENTO"&&result.sent===0&&result.log.some(s=>s.includes("AGUARDANDO ATENDIMENTO"))&&result.log.some(s=>s.includes("aguardando_humano=true")));
console.log(JSON.stringify({pdfExecutorChecks:8,pdfBeforePublishedText:true,noSemanticAuthorization:true,realWhatsAppMessages:0,productionWrites:0}));
`;
await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(root+'/scripts/testar-resposta-publicada-estrita.mjs','utf8')+integration).toString('base64'));
