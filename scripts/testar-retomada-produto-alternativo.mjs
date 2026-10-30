import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import assert from 'node:assert/strict';
function load(path,mocks={}){const exports={};const source=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;vm.runInNewContext(source,{exports,require:id=>{if(id in mocks)return mocks[id];throw Error(id);},process:{env:{}},console,Set,Map,Date,structuredClone});return exports;}
const data=load('lib/whatsapp-published-budget-data.ts'),names=load('lib/whatsapp-customer-name.ts');
const menu=load('lib/whatsapp-menu-choice.ts'),identity=load('lib/whatsapp-published-step-identity.ts');
const plan=load('lib/whatsapp-published-response-plan.ts',{'@/lib/whatsapp-published-budget-data':data,'@/lib/whatsapp-menu-choice':menu,'@/lib/whatsapp-published-step-identity':identity,'@/lib/whatsapp-explicit-input':{categoriaCatalogoExplicita:()=>null}});
const audit=load('lib/whatsapp-flow-audit.ts',{'@/lib/whatsapp-menu-choice':menu});
const f={...audit.organizarFluxoConversacional(JSON.parse(fs.readFileSync('scripts/fixtures/fluxo-conversacional-legado.json','utf8'))).fluxo,disponivel:true,problemas:[],publicado_em:'2026-10-30T12:00:00Z'};
const resume=load('lib/whatsapp-resume-budget.ts',{'@/lib/whatsapp-published-response-plan':plan,'@/lib/whatsapp-player-list-data':{somenteListaJogadores:()=>false},'@/lib/whatsapp-customer-name':names});
const extract=load('lib/whatsapp-published-budget-extract.ts',{'@/lib/whatsapp-explicit-input':{},'@/lib/whatsapp-budget-form':{},'@/lib/whatsapp-customer-name':names,'@/lib/whatsapp-ai-usage':{},'@/lib/whatsapp-published-budget-data':data});
const fontes=['bom dia','Gostaria de um orçamentp para 30 coletes ou camisas','pra baba','Meu nome é Jorge'];
const mensagens=fontes.map((texto,i)=>({id:String(i),direcao:'ENTRADA',tipo:'TEXT',texto}));
const c=resume.candidatoRetomadaColeta(f,{},mensagens,{});assert.ok(c);
const coleta=await extract.extrairDadosOrcamentoPublicado(c.fontes,undefined,{retomadaInicial:true});
assert.equal(coleta.dados.nome_cliente,'Jorge');assert.equal(coleta.dados.__quantidade_sem_produto,30);assert.equal(coleta.dados.itens_orcamento.length,0);assert.equal(coleta.completo,false);assert.ok(!coleta.faltantes.includes('nome'));assert.ok(!coleta.faltantes.includes('quantidade'));
const p=plan.planejarRespostaEstrita(f,c.estado,c.textoInicial,true,true,coleta);assert.ok(p.seguro,JSON.stringify(p));
assert.ok(p.passos.some(s=>s.tipo==='TEXTO'&&s.texto.includes('Produto')));assert.ok(!p.passos.some(s=>s.tipo==='PDF'));
assert.equal(resume.candidatoRetomadaColeta(f,{},mensagens,{processo_id:'existente'}),null);
assert.equal(resume.candidatoRetomadaColeta(f,{},[...mensagens,{direcao:'SAIDA',tipo:'DOCUMENT',texto:'pedido.pdf'}],{}),null);
console.log(JSON.stringify({checks:11,messagesSent:0,productionWrites:0}));
