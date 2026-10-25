import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const cache={};
function load(path,names){
 let js=stripTypeScriptTypes(fs.readFileSync(path,'utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>'const {'+n+'}=require('+JSON.stringify(p)+');').replace(/export\s+/g,'');
 const out={};vm.runInNewContext(js+'\nObject.assign(exports,{'+names.join(',')+'});',{exports:out,require:p=>cache[p],Date,Set,Map,console});return out;
}
cache['@/lib/whatsapp-published-step-identity']=load('lib/whatsapp-published-step-identity.ts',['respostaInformativaPublicada']);
cache['@/lib/whatsapp-explicit-input']={categoriaCatalogoExplicita:()=>null};
cache['@/lib/whatsapp-published-budget-data']=load('lib/whatsapp-published-budget-data.ts',['resumirDadosPublicados','perguntasPublicadas']);
cache['@/lib/whatsapp-published-response-plan']=load('lib/whatsapp-published-response-plan.ts',['planejarRespostaEstrita']);
const {reconciliarDadosOrcamento:run}=load('lib/whatsapp-budget-reconciliation.ts',['reconciliarDadosOrcamento']);
const fluxo={disponivel:true,problemas:[],publicado_em:'2026-10-23T19:00:00Z',nodes:[
 {id:'solicitar-dados-orcamento-pos-catalogo',type:'ai'},
 {id:'resposta',type:'customer'}, {id:'ler-contexto-orcamento',type:'collect'},
 {id:'dados-orcamento-faltando',type:'condition'},
 {id:'confirmar-dados-orcamento',type:'ai',text:'Dados:\n{resumo_do_orcamento}\nPosso gerar?',choices:['Sim, pode gerar','Quero alterar']},
 {id:'perguntar-dados-faltantes',type:'ai',text:'{perguntas_dados_faltantes}'}
],edges:[
 {from:'solicitar-dados-orcamento-pos-catalogo',to:'resposta'},
 {from:'resposta',to:'ler-contexto-orcamento'},
 {from:'ler-contexto-orcamento',to:'dados-orcamento-faltando'},
 {from:'dados-orcamento-faltando',to:'confirmar-dados-orcamento',label:'Não'},
 {from:'dados-orcamento-faltando',to:'perguntar-dados-faltantes',label:'Sim'}]};
const fixture=()=>({fluxo:structuredClone(fluxo),thread:{processo_id:'quote',cliente_id:'client',cliente_nome:'Carlos Silva',dados_coletados:{itens_orcamento:[{categoria:'CAMISA',descricao:'Camisas',quantidade:3,modelo:'',tamanhos:'Uma m e duas g'}]}},processo:{id:'quote',cliente_id:'client',ativo:true,fase:'ORCAMENTO',status:'EM_ABERTO',numero:7001},itens:[],estado:{bloco_atual:'perguntar-dados-faltantes'},mensagens:[
 ...['Boa tarde','Falei com vc sobre a camisa','Vou querer 3','Uma m e duas g','Carlos','Face unica'].map((texto,i)=>({id:'in'+i,direcao:'ENTRADA',tipo:'TEXT',texto})),
 {id:'human',direcao:'SAIDA',tipo:'TEXT',enviado_por:'seller',texto:'Manga longa Carlos? correto?'},
 {id:'yes',direcao:'ENTRADA',tipo:'TEXT',texto:'Isso'},
 {id:'audio',direcao:'ENTRADA',tipo:'AUDIO'},
 {id:'deleted',direcao:'SAIDA',tipo:'TEXT',texto:'Esta mensagem foi apagada.'}
]});
let checks=0;const ok=(v,n)=>{assert.ok(v,n);checks++;};
let f=fixture(),before=JSON.stringify(f),r=run(f);
ok(r.coleta.completo,'complete history');ok(r.dados.nome_cliente==='Carlos Silva','confirmed first name uses linked client identity');
ok(r.dados.itens_orcamento[0].descricao==='Camiseta manga longa','human question and client confirmation');
ok(r.dados.itens_orcamento[0].tamanhos==='1 M, 2 G','spoken sizes normalized');
ok(r.dados.itens_orcamento[0].quantidade===3&&r.dados.itens_orcamento[0].modelo==='FACE_UNICA','quantity and model');
ok(JSON.stringify(f)===before,'input quote/history unchanged');
let p=cache['@/lib/whatsapp-published-response-plan'].planejarRespostaEstrita(fluxo,r.estado,'sim',true,null,r.coleta);
ok(p.seguro&&!p.passos.some(x=>x.tipo==='ORCAMENTO_PDF')&&p.estado.bloco_atual==='confirmar-dados-orcamento','old yes cannot generate PDF');
f=fixture();f.itens=[{descricao:'Camiseta manga longa sublimação total',quantidade:3,valor_unitario:42}];ok(run(f).coleta.completo,'existing matching item');
for(const change of [f=>f.processo.cliente_id='other',f=>f.mensagens.push({direcao:'ENTRADA',tipo:'TEXT',texto:'Dupla face'}),f=>f.itens=[{descricao:'Camisa face única',quantidade:3}],f=>f.itens=[{descricao:'Camiseta manga longa',quantidade:4}],f=>f.mensagens.push({direcao:'ENTRADA',tipo:'TEXT',texto:'Vou querer 4'}),f=>f.fluxo.edges.splice(2,1)]){f=fixture();change(f);assert.throws(()=>run(f));checks++;}
f=fixture();f.estado.reiniciado_em='2026-10-24';ok(run(f).preservado,'restart boundary');
f=fixture();f.processo.status='EM_NEGOCIACAO';ok(run(f).preservado,'negotiation preserved');
f=fixture();f.mensagens.push({direcao:'SAIDA',tipo:'DOCUMENT',meta_message_id:'receipt',status:'ENTREGUE',raw_json:{processo_id:'quote'}});ok(run(f).preservado,'sent PDF preserved');
f=fixture();f.mensagens[6].enviado_por=null;ok(!/manga longa/.test(run(f).dados.itens_orcamento[0].descricao),'untrusted question cannot define sleeve');
f=fixture();f.estado.bloco_atual='enviar-chave-pix-cadastrada';ok(run(f).preservado,'advanced flow not rewound');
f=fixture();f.estado.bloco_atual='confirmar-dados-orcamento';f.mensagens.push({direcao:'SAIDA',tipo:'TEXT',texto:'Confirmação',raw_json:{origem:'FLUXO_PUBLICADO_ESTRITO',bloco:'confirmar-dados-orcamento',publicado_em:fluxo.publicado_em}});ok(run(f).preservado,'existing confirmation not repeated');
f=fixture();f.estado.reiniciado_em='2026-10-24T15:30:00Z';f.mensagens=f.mensagens.map((m,i)=>({...m,criado_em:new Date(Date.parse('2026-10-24T18:57:00Z')+i*1000).toISOString()}));
ok(run(f).coleta.completo,'new customer history after restart resumes normally');
f.mensagens.unshift({id:'old',direcao:'ENTRADA',tipo:'TEXT',texto:'Dupla face',criado_em:'2026-10-24T14:00:00Z'});
ok(run(f).dados.itens_orcamento[0].modelo==='FACE_UNICA','old history before restart never reused');
f.itens=[{descricao:'Camisa dupla face',quantidade:99}];f.processo.criado_em='2026-10-24T14:00:00Z';ok(run(f).preservado,'old operational quote items stay protected after restart');
let sqls=[],released=false,off=false,change=false;
const dbFixture=fixture();
dbFixture.thread.modo_atendimento='IA';
async function query(sql,args){
 sqls.push(sql);
 if(sql.includes('pg_try_advisory_xact_lock'))return {rows:[{ok:true}]};
 if(sql.includes('SELECT t.*'))return {rows:[{...dbFixture.thread,modo_atendimento:off?'HUMANO':'IA'}]};
 if(sql.startsWith('SELECT * FROM processos '))return {rows:[dbFixture.processo]};
 if(sql.startsWith('SELECT * FROM processo_itens'))return {rows:dbFixture.itens};
 if(sql.startsWith('SELECT * FROM whatsapp_fluxo_estados'))return {rows:[dbFixture.estado]};
 if(sql.startsWith('SELECT id,direcao'))return {rows:dbFixture.mensagens};
 if(sql.startsWith('SELECT id FROM whatsapp_thread_mensagens'))return {rows:[{id:change?'new':dbFixture.mensagens.at(-1).id}]};
 if(sql.startsWith('SELECT publicado_em'))return {rows:[{publicado_em:fluxo.publicado_em}]};
 return {rows:[],rowCount:1};
}
cache['@/lib/db']={db:{connect:async()=>({query,release(){released=true}})}};
cache['@/lib/whatsapp-flow-runtime']={obterFluxoPublicadoParaIA:async()=>fluxo};
cache['@/lib/whatsapp-flow-experimental-state']={garantirEstadoFluxo:async()=>{}};
cache['@/lib/whatsapp-budget-reconciliation']={reconciliarDadosOrcamento:run};
const {reconciliarOrcamentoVinculado:stored}=load('lib/whatsapp-budget-reconciliation-store.ts',['reconciliarOrcamentoVinculado']);
let result=await stored('fixture');ok(result.reconciliado&&result.enviada===false&&released,'activation reconciles without sending');
ok(sqls.some(q=>q==='COMMIT')&&!sqls.some(q=>/^(?:UPDATE|INSERT INTO|DELETE FROM) (?:processos|processo_itens|clientes|whatsapp_thread_mensagens)/.test(q)),'no quote, items, prices, client, or history writes');
sqls=[];off=true;await assert.rejects(()=>stored('fixture'),/IA OFF/);ok(sqls.includes('ROLLBACK')&&!sqls.some(q=>q.startsWith('UPDATE')),'OFF guard');
off=false;change=true;sqls=[];await assert.rejects(()=>stored('fixture'),/Histórico mudou/);ok(!sqls.some(q=>q.startsWith('UPDATE')),'new message invalidates reconciliation');
console.log(JSON.stringify({passed:checks,messagesToRealContacts:0,quoteWrites:0}));
