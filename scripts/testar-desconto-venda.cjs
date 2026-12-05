const fs=require('fs'),vm=require('vm');
const ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
function load(path,mocks){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:n=>{if(n in mocks)return mocks[n];throw Error(n)},Response,Request,console});return exports;}
(async()=>{
const quote=load('lib/quote-discount.ts',{});
const helper=load('lib/sale-item-total.ts',{'@/lib/quote-discount':quote});
const item={quantidade:4,valor_unitario:65,desconto:0};
assert.equal(helper.calcularTotalItensVenda([item],{}).total,260);
assert.equal(helper.calcularTotalItensVenda([item],{desconto_tipo:'PERCENTUAL',desconto_valor:10}).total,234);
assert.equal(helper.calcularTotalItensVenda([item],{desconto_total:20}).total,240);
assert.throws(()=>helper.calcularTotalItensVenda([],{}));
const pg=new PGlite();await pg.exec(`CREATE TABLE processos(id text primary key,fase text,ativo boolean,vendedor_id text,equipe_empresa text,status text,numero int,cliente_id text,valor_total numeric,desconto_total numeric,desconto_tipo text,desconto_valor numeric,observacoes text,data_prevista_entrega date,data_inicio_producao timestamptz,atualizado_em timestamptz,valor_pago numeric,status_financeiro text);
CREATE TABLE processo_itens(id serial,processo_id text,produto_id text,descricao text,quantidade numeric,valor_unitario numeric,desconto numeric,subtotal numeric);
CREATE TABLE pagamentos(processo_id text,valor numeric);
CREATE TABLE processo_historico(processo_id text,tipo_evento text,descricao text,usuario_id text,dados_anteriores jsonb,dados_novos jsonb);
INSERT INTO processos(id,fase,ativo,status,numero,valor_total,desconto_total)VALUES('3099','VENDA',true,'LAYOUT_APROVACAO',3099,130,0);
INSERT INTO pagamentos VALUES('3099',130);`);
const client={query:async(s,a)=>{const r=await pg.query(s,a);return {...r,rowCount:r.rows.length||r.affectedRows||0}},release(){}};
const route=load('app/api/vendas/[id]/route.ts',{
'@/lib/ensure-quote-discount-schema':{ensureQuoteDiscountSchema:async()=>{}},'@/lib/sale-item-total':helper,'@/lib/vendedor-comercial':{vendedorComercialSql:()=> 'true'},'@/lib/order-stage-sync':{alterarEtapaPedido:async()=>{}},'@/lib/order-stage-names':{ETAPAS_PEDIDO:[{status:'LAYOUT_APROVACAO'}],normalizarStatusPedido:s=>s},'@/lib/db':{db:{...client,connect:async()=>client}},'@/lib/auth':{getSession:async()=>({userId:'vendedor'})},'@/lib/commercial-name':{nomeOuNull:s=>s},'@/lib/ensure-process-lifecycle-schema':{ensureProcessLifecycleSchema:async()=>{}},'@/lib/financeiro':{calcularStatusFinanceiro:(t,p)=>p>=t?'PAGO':p>0?'PARCIAL':'PENDENTE'},'@/lib/material-em-loja-notification':{notificarMaterialEmLoja:async()=>{}}
});
const patch=body=>route.PATCH(new Request('https://erp.test/api/vendas/3099',{method:'PATCH',body:JSON.stringify(body)}),{params:Promise.resolve({id:'3099'})});
let r=await patch({itens:[item],valor_total:130});assert.equal(r.status,200,await r.text());
let p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),260);assert.equal(Number(p.valor_pago),130);assert.equal(p.status_financeiro,'PARCIAL');
r=await patch({itens:[{...item,quantidade:1}],valor_total:260});assert.equal(r.status,400);p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),260);assert.equal(Number((await pg.query('SELECT quantidade FROM processo_itens')).rows[0].quantidade),4);
await pg.exec("UPDATE processos SET desconto_tipo='PERCENTUAL',desconto_valor=10");r=await patch({itens:[item],valor_total:130});assert.equal(r.status,200,await r.text());p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),234);assert.equal(Number(p.desconto_total),26);

r=await patch({desconto_tipo:'VALOR',desconto_valor:30,valor_total:1});assert.equal(r.status,200,await r.text());p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),230);assert.equal(Number(p.desconto_total),30);
r=await patch({desconto_tipo:'PERCENTUAL',desconto_valor:20});assert.equal(r.status,200,await r.text());p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),208);assert.equal(Number(p.desconto_total),52);
r=await patch({desconto_tipo:'VALOR',desconto_valor:200});assert.equal(r.status,400);p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),208);
await pg.exec("UPDATE processos SET status='PRENSA',data_inicio_producao=now()");r=await patch({desconto_tipo:'VALOR',desconto_valor:10});assert.equal(r.status,200,await r.text());p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),250);

// Correção de quantidade em entregue preserva pagamentos e histórico.
await pg.exec("UPDATE processos SET status='ENTREGUE',valor_total=3504.82,desconto_tipo='VALOR',desconto_valor=365,desconto_total=365; UPDATE pagamentos SET valor=3504.82");
const corrigidos=[{descricao:'CAMISA dupla face',quantidade:24,valor_unitario:90},{descricao:'COLETE',quantidade:6,valor_unitario:65},{descricao:'SHORT',quantidade:24,valor_unitario:55}];
r=await patch({itens:corrigidos,valor_total:3505});assert.equal(r.status,200,await r.text());
p=(await pg.query("SELECT * FROM processos WHERE id='3099'")).rows[0];assert.equal(Number(p.valor_total),3505);assert.equal(Number(p.valor_pago),3504.82);assert.equal(p.status_financeiro,'PARCIAL');assert.equal(p.status,'ENTREGUE');
const hist=(await pg.query('SELECT dados_anteriores,dados_novos FROM processo_historico ORDER BY ctid DESC LIMIT 1')).rows[0];assert.ok(hist.dados_anteriores.itens);assert.equal(hist.dados_novos.itens[0].quantidade,24);
r=await patch({valor_total:4000});assert.equal(r.status,400);
r=await patch({itens:[{descricao:'CAMISA',quantidade:23.998,valor_unitario:90}]});assert.equal(r.status,400);assert.match((await r.json()).erro,/quantidade inteira/);
assert.equal(helper.calcularTotalItensVenda([{descricao:'BANDEIRA m²',quantidade:1.5,valor_unitario:200}],{}).total,300);
assert.equal(Number((await pg.query('SELECT valor FROM pagamentos')).rows[0].valor),3504.82);

const ui=ts.transpileModule(fs.readFileSync('components/VendasLista.tsx','utf8'),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});assert.equal(ui.diagnostics.length,0);
await pg.close();console.log('OK: API recalcula 2→4 sem aceitar total antigo; preserva pagamento, atualiza saldo, mantém desconto e reverte redução abaixo do pago.');
})().catch(e=>{console.error(e);process.exitCode=1});
