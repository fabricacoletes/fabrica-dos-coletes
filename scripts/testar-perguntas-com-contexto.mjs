import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';
function load(file,mocks,names){
 const js=stripTypeScriptTypes(fs.readFileSync(file,'utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,names)=>'const {'+names+'}=mocks;').replace(/export /g,'');
 const ctx={mocks};vm.createContext(ctx);vm.runInContext(js,ctx);return Object.fromEntries(names.map(n=>[n,ctx[n]]));
}
const budget=load('lib/whatsapp-published-budget-data.ts',{},['resumirDadosPublicados','perguntasPublicadas','validarColetaPublicada']);
const names=load('lib/whatsapp-customer-name.ts',{},['nomeCompletoConfirmado','nomeExplicitoNaMensagem']);
const input=load('lib/whatsapp-explicit-input.ts',{...budget,...names},['coletaSimplesExplicita','categoriaCatalogoExplicita']);
const plan=load('lib/whatsapp-published-response-plan.ts',{...budget,...input,respostaInformativaPublicada:()=>null},['planejarRespostaEstrita']).planejarRespostaEstrita;
const question='Para preparar o orçamento, preciso:\n1️⃣ Nome e sobrenome do responsável\n2️⃣ Produto(s) desejado(s)\n3️⃣ Modelo (face única ou dupla face)\n4️⃣ Quantidade de cada produto\n5️⃣ Tamanhos (se souber)';
const flow={disponivel:true,problemas:[],nodes:[
 {id:'inicio',type:'ai',choices:['Quero orçamento']},
 {id:'tag-gerar-orcamento',type:'label',title:'GERAR ORÇAMENTO'},
 {id:'solicitar-dados-orcamento-pos-catalogo',type:'ai',text:question},
 {id:'resposta-cliente',type:'customer'},
 {id:'ler-contexto-orcamento',type:'collect'},
 {id:'dados-orcamento-faltando',type:'condition'},
 {id:'perguntar-dados-faltantes',type:'ai',text:'Preciso destas informações:\n{perguntas_dados_faltantes}'},
 {id:'confirmar-dados-orcamento',type:'ai',text:'Perfeito!\n{resumo_do_orcamento}\nPosso seguir?',choices:['Sim, pode gerar','Quero alterar']}
],edges:[
 {from:'inicio',to:'tag-gerar-orcamento',label:'Quero orçamento'},
 {from:'tag-gerar-orcamento',to:'solicitar-dados-orcamento-pos-catalogo'},
 {from:'solicitar-dados-orcamento-pos-catalogo',to:'resposta-cliente'},
 {from:'resposta-cliente',to:'ler-contexto-orcamento'},
 {from:'ler-contexto-orcamento',to:'dados-orcamento-faltando'},
 {from:'dados-orcamento-faltando',to:'perguntar-dados-faltantes',label:'Sim'},
 {from:'dados-orcamento-faltando',to:'confirmar-dados-orcamento',label:'Não'}
]};
const state={bloco_atual:'inicio',aguardando_cliente:true};
const execute=(coleta,f=flow,s=state)=>plan(f,s,'Quero orçamento',true,null,coleta);
assert.equal(execute(null).motivo,'Coleta de orçamento necessária.');
const tai=input.coletaSimplesExplicita(['Meu nome é Tainá Lopes','Quero 20 coletes dupla face tamanho M']);
assert.ok(tai.completo);let result=execute(tai);assert.ok(result.seguro);
assert.equal(result.estado.bloco_atual,'confirmar-dados-orcamento');
const text=result.passos.filter(p=>p.tipo==='TEXTO').map(p=>p.texto).join('\n');
for(const value of ['Tainá Lopes','20','dupla face','M'])assert.ok(text.includes(value));
assert.ok(!text.includes('Nome e sobrenome'));assert.ok(!result.passos.some(p=>p.tipo==='ORCAMENTO_PDF'));
assert.ok(result.passos.some(p=>p.tipo==='DADOS_COLETADOS'));
const empty={valor:'',evidencia:''};
const partial=budget.validarColetaPublicada({confianca:'ALTA',nome:{valor:'Tainá Lopes',evidencia:'Tainá Lopes'},equipe:empty,itens:[{produto:{valor:'COLETE',evidencia:'coletes'},modelo:empty,quantidade:{valor:null,evidencia:''},tamanhos:empty}]},['Meu nome é Tainá Lopes','Quero coletes']);
assert.ok(partial&&!partial.completo);result=execute(partial);assert.ok(result.seguro);
const missing=result.passos.find(p=>p.tipo==='TEXTO').texto;
assert.ok(missing.includes('Modelo')&&missing.includes('Quantidade'));assert.ok(!missing.includes('Nome e sobrenome')&&!missing.includes('Produto(s)')&&!missing.includes('Tamanhos'));
// Existing waiting question can also collect the previous history on a new trigger.
assert.equal(execute(tai,flow,{bloco_atual:'solicitar-dados-orcamento-pos-catalogo',aguardando_cliente:true}).estado.bloco_atual,'confirmar-dados-orcamento');
for(const edges of [
 flow.edges.filter(e=>e.from!=='solicitar-dados-orcamento-pos-catalogo'),
 [...flow.edges,{from:'resposta-cliente',to:'perguntar-dados-faltantes'}],
 flow.edges.map(e=>e.from==='resposta-cliente'?{...e,to:'solicitar-dados-orcamento-pos-catalogo'}:e)
])assert.equal(execute(tai,{...flow,edges}).seguro,false);
// Preserve published confirmations and literal evidence validation.
assert.throws(()=>budget.validarColetaPublicada({confianca:'BAIXA',itens:[]},[]));
console.log('Aprovado: Tai completa vai à confirmação, parcial pergunta só modelo/quantidade, sem PDF automático; conexões ausentes, ambíguas, ciclos e coleta insegura bloqueados. Sem envio real.');
