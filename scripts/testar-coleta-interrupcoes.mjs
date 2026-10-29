import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import assert from 'node:assert/strict';
const cache = {};
function load(path, mocks = {}) {
 if(cache[path])return cache[path];
 const exports = {};
 const source = ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(source,{exports,require:id=>{if(id in mocks)return mocks[id];throw Error('Dependência não simulada: '+id);},console,Set,Map,Date,structuredClone});
 return cache[path]=exports;
}
const names=load('lib/whatsapp-customer-name.ts');
const data=load('lib/whatsapp-published-budget-data.ts');
const explicit=load('lib/whatsapp-explicit-input.ts',{'@/lib/whatsapp-customer-name':names,'@/lib/whatsapp-published-budget-data':data});
const menu=load('lib/whatsapp-menu-choice.ts');
const identity=load('lib/whatsapp-published-step-identity.ts');
const plan=load('lib/whatsapp-published-response-plan.ts',{'@/lib/whatsapp-menu-choice':menu,'@/lib/whatsapp-published-budget-data':data,'@/lib/whatsapp-explicit-input':explicit,'@/lib/whatsapp-published-step-identity':identity});
let checks=0;const check=(condition)=>{assert.ok(condition);checks++;};
const fontes=['Valeson Barbosa de sena','Presiso de 12 camisa','De time','Blz','2','3','Manda foto dos modelos de camisas'];
const coleta=explicit.coletaFragmentadaExplicita(fontes,'Valeson Barbosa De Sena');
check(coleta.dados.nome_cliente==='Valeson Barbosa de sena');
check(coleta.dados.itens_orcamento[0].quantidade===12);
check(coleta.dados.itens_orcamento[0].categoria==='CAMISA');
check(coleta.dados.itens_orcamento[0].modelo==='');
check(coleta.faltantes.length===1&&coleta.faltantes[0]==='modelo');
check(explicit.coletaFragmentadaExplicita([...fontes,'Quero 20 camisas'],'Valeson')===null);
check(explicit.categoriaCatalogoExplicita('Manda foto dos modelos de camisas')==='CAMISA');
check(explicit.categoriaCatalogoExplicita('Quero orçamento de camisas')===null);
check(explicit.categoriaCatalogoExplicita('Não manda foto de camisas')===null);
const perguntas='Para montar seu orçamento, me informe:\n\n1️⃣ Nome e sobrenome do responsável\n2️⃣ Produto(s) desejado(s)\n3️⃣ Modelo (face única ou dupla face, quando se aplicar)\n4️⃣ Quantidade de cada produto';
const pergunta=data.perguntasPublicadas(perguntas,coleta.faltantes,coleta.dados);
check(pergunta==='• Modelo (face única ou dupla face, quando se aplicar)');
const f={disponivel:true,problemas:[],nodes:[
 {id:'perguntar-dados-faltantes',type:'ai',text:'{perguntas_dados_faltantes}'},
 {id:'solicitar-dados-orcamento-pos-catalogo',type:'ai',text:perguntas},
 {id:'escolher-categoria-produtos',type:'ai',choices:['1️⃣ Camisas']},
 {id:'catalogo-camisas',type:'catalog'},
 {id:'pos-catalogo-camisas',type:'ai',text:'Camisas publicadas.',choices:['1️⃣ Quero um orçamento']}
 ],edges:[{id:'cat',from:'escolher-categoria-produtos',to:'catalogo-camisas',sourceHandle:'1️⃣ Camisas'},
 {id:'next',from:'catalogo-camisas',to:'pos-catalogo-camisas',sourceHandle:'__default'}]};
const state={bloco_atual:'perguntar-dados-faltantes',aguardando_cliente:true};
const p=plan.planejarRespostaEstrita(f,state,'Manda foto dos modelos de camisas',true);
check(p.seguro);check(p.passos[0].tipo==='CATALOGO');check(p.passos[0].categoria==='CAMISA');
check(p.estado.bloco_atual==='pos-catalogo-camisas');
check(!p.passos.some(x=>x.tipo==='DADOS_COLETADOS'));
check(!plan.planejarRespostaEstrita({...f,edges:[]},state,'Manda foto dos modelos de camisas',true).seguro);
check(identity.textoPertenceAoBlocoPublicado(f,'solicitar-dados-orcamento-pos-catalogo',perguntas.replace(/^[ \t]*[1-5](?:️⃣|[.)-])[ \t]*/gmu,'• ')));
check(!identity.textoPertenceAoBlocoPublicado(f,'solicitar-dados-orcamento-pos-catalogo','Preço inventado'));
const anterior={nome_cliente:'',equipe_empresa:'',itens_orcamento:[{categoria:'COLETE',descricao:'Coletes',modelo:'',quantidade:null,tamanhos:''}]};
const linhas=explicit.coletaCamposEmLinhas('Roberto Filho\nDupla face\n12',anterior);
check(linhas.completo);check(linhas.dados.nome_cliente==='Roberto Filho');check(linhas.dados.itens_orcamento[0].quantidade===12);check(linhas.dados.itens_orcamento[0].modelo==='DUPLA_FACE');
for(const texto of ['Roberto Filho\nDupla face\n12 peças','Roberto Filho\n12\nDupla face','Roberto Filho\r\nDupla face\r\n12'])check(explicit.coletaCamposEmLinhas(texto,anterior).completo);
for(const texto of ['Roberto Filho\nDupla face','Roberto Filho\nDupla face\n0','Roberto Filho\n12\n13','Quero orçamento\nDupla face\n12','Roberto Filho\nDupla face\n12 ou 20'])check(explicit.coletaCamposEmLinhas(texto,anterior)===null);
check(explicit.coletaCamposEmLinhas('Roberto Filho\nDupla face\n12',{...anterior,itens_orcamento:[...anterior.itens_orcamento,...anterior.itens_orcamento]})===null);
check(explicit.coletaCamposEmLinhas('Roberto Filho\nDupla face\n12',{...anterior,nome_cliente:'Outra pessoa'})===null);
check(anterior.itens_orcamento[0].quantidade===null);
// A desistência real do print encerra a automação sem enviar nova mensagem.
const executorSource=fs.readFileSync('lib/whatsapp-published-response.ts','utf8');
const compiled=ts.transpileModule(executorSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
for(const texto of ['Ta bom deixa qeto','deixa quieto','desisto','desconto']){
 const queries=[];let sends=0;const conn={query:async(sql,args)=>{queries.push({sql,args});if(sql.includes('pg_try_advisory_lock'))return {rows:[{ok:true}]};if(sql.includes('RETURNING id'))return {rowCount:1,rows:[{id:'x'}]};return {rows:[],rowCount:0};}};
 const exports={};vm.runInNewContext(compiled,{exports,require:id=>id==='@/lib/db'?{db:{connect:async()=>({...conn,release(){}})}}:id==='@/lib/meta-whatsapp'?{enviarTextoWhatsapp:async()=>{sends++;}}:{},console,process:{env:{}},Date,Set,Map});
 const r=await exports.executarRespostaPublicada({threadId:'t',mensagemId:'m',waId:'test',texto});
 check(r.enviada===false);check(sends===0);check(queries.some(q=>q.sql.includes('modo_atendimento=\'AGUARDANDO\'')));
}
console.log(JSON.stringify({checks,messagesSent:0,productionWrites:0}));
