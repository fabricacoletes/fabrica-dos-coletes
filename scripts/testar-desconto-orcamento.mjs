import * as crypto from 'node:crypto';import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';
function load(path,mocks={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(!(id in mocks))throw Error(id);return mocks[id]},Response,console});return exports;}
const calc=load('lib/quote-discount.ts'),quote=load('lib/quote-total.ts');let checks=0;
const itens=[{descricao:'Camisas',quantidade:10,valor_unitario:30},{descricao:'Shorts',quantidade:5,valor_unitario:20}];
for(const [tipo,valor,desconto,total] of [['VALOR',50,50,350],['PERCENTUAL',10,40,360],['PERCENTUAL',12.5,50,350],['VALOR',0,0,400],['PERCENTUAL',100,400,0],['VALOR',400,400,0]]){
 const r=calc.calcularDescontoOrcamento(itens,tipo,valor);assert.equal(r.desconto,desconto);assert.equal(r.total,total);assert.equal(quote.quoteTotal(r.total,r.subtotal,r.desconto).liquido,total);checks++;
}
for(const [tipo,valor] of [['VALOR',-1],['VALOR',401],['PERCENTUAL',101],['PERCENTUAL',-1],['INVALIDO',1],['VALOR','texto'],['VALOR',1.001],['PERCENTUAL',Infinity]]){assert.throws(()=>calc.calcularDescontoOrcamento(itens,tipo,valor));checks++;}
const small=calc.calcularDescontoOrcamento([{quantidade:3,valor_unitario:0.1}],'PERCENTUAL',10);assert.equal(small.subtotal,0.3);assert.equal(small.total,0.27);checks++;
const legacy={itens:[{quantidade:10,valor_unitario:30,desconto:25},{quantidade:5,valor_unitario:20,desconto:10}],desconto_total:15};
const edit=calc.descontoParaEdicao(legacy);assert.equal(edit.desconto_valor,'50');assert.equal(calc.calcularDescontoOrcamento(legacy.itens.map(i=>({...i,desconto:0})),edit.desconto_tipo,edit.desconto_valor).total,350);checks++;
assert.equal(calc.descontoParaEdicao({itens,desconto_tipo:'PERCENTUAL',desconto_valor:12.5,desconto_total:50}).desconto_tipo,'PERCENTUAL');checks++;
assert.equal(calc.descontoParaEdicao({itens,desconto_total:50}).desconto_valor,'50');checks++;
async function route(method,tipo,valor,produtos=itens){
 const queries=[];const db={query:async(sql,args=[])=>{queries.push({sql,args});if(sql.includes('SELECT id FROM vendedores'))return {rows:[{id:'seller'}],rowCount:1};if(sql.includes('SELECT id FROM whatsapp_threads'))return {rows:[],rowCount:0};if(sql.includes('FOR UPDATE'))return {rows:[{fase:'ORCAMENTO',status:'EM_ABERTO',numero:1}],rowCount:1};if(sql.includes('INSERT INTO processos'))return {rows:[{id:'quote',numero:1}],rowCount:1};return {rows:[],rowCount:0};},connect:async()=>({query:db.query,release(){}})};
 const mocks={'node:crypto':crypto,'@/lib/quote-status-sync':load('lib/quote-status-sync.ts'),'@/lib/whatsapp-order-links':{ensureWhatsappOrderLinksSchema:()=>{throw Error('Unexpected WhatsApp link in discount fixture');},selecionarPedidoConversa:()=>{throw Error('Unexpected WhatsApp selection in discount fixture');}},'@/lib/quote-discount':calc,'@/lib/ensure-quote-discount-schema':{ensureQuoteDiscountSchema:async()=>{}},'@/lib/db':{db},'@/lib/auth':{getSession:async()=>({userId:'seller'})},'@/lib/commercial-name':{nomeOuNull:v=>v},'@/lib/vendedor-comercial':{vendedorComercialSql:()=>"true"},'@/lib/ensure-commercial-names':{},'@/lib/whatsapp-label-flow':{}};
 const api=load(method==='POST'?'app/api/orcamentos/route.ts':'app/api/orcamentos/[id]/route.ts',mocks);
 const response=await api[method]({json:async()=>({cliente_id:'client',vendedor_id:'seller',itens:produtos,desconto_tipo:tipo,desconto_valor:valor})},{params:Promise.resolve({id:'quote'})});
 return {response,queries};
}
for(const method of ['POST','PUT']){
 for(const [tipo,valor,total,discount] of [['VALOR',50,350,50],['PERCENTUAL',10,360,40]]){
  const {response,queries}=await route(method,tipo,valor);assert.ok(response.ok,await response.text());
  const saved=queries.find(q=>method==='POST'?q.sql.includes('INSERT INTO processos'):q.sql.includes('UPDATE processos SET'));
  assert.equal(saved.args[method==='POST'?6:7],total);assert.equal(saved.args[method==='POST'?7:8],discount);assert.equal(saved.args[method==='POST'?8:10],tipo);assert.equal(saved.args[method==='POST'?9:11],valor);assert.ok(queries.some(q=>q.sql==='COMMIT'));checks++;
 }
 const {response,queries}=await route(method,'PERCENTUAL',101);assert.equal(response.status,400);assert.ok(queries.some(q=>q.sql==='ROLLBACK'));assert.ok(!queries.some(q=>q.sql.includes('INSERT INTO processos')||q.sql.includes('UPDATE processos SET')));checks++;
}

for(const item of [
 {quantidade:3,valor_unitario:0.335},
 {quantidade:1,valor_unitario:10,desconto:0.005},
 {quantidade:1,valor_unitario:1.001},
 {quantidade:1,valor_unitario:10,desconto:1.001}
]){
 assert.throws(()=>calc.calcularDescontoOrcamento([item],'VALOR',0),/duas casas decimais/);checks++;
 for(const method of ['POST','PUT']){
  const {response,queries}=await route(method,'VALOR',0,[item]);
  assert.equal(response.status,400);assert.ok(queries.some(q=>q.sql==='ROLLBACK'));
  assert.ok(!queries.some(q=>q.sql.includes('INSERT INTO processos')||q.sql.includes('UPDATE processos SET')));
  checks++;
 }
}
for(const [quantidade,valor_unitario,total] of [[3,0.34,1.02],[3,19.99,59.97],[0.25,200,50],[1.5,60,90]]){
 const r=calc.calcularDescontoOrcamento([{quantidade,valor_unitario}],'VALOR',0);
 assert.equal(r.total,total);assert.equal(quote.quoteTotal(r.total,r.subtotal,r.desconto).liquido,total);checks++;
}

console.log(JSON.stringify({result:'SUCCESS',checks,productionWrites:0}));
