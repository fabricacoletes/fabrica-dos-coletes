import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// Exercita a funcao real de conversao com cliente SQL simulado; sem banco externo.
const source=readFileSync("lib/orcamento-conversao.ts","utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const syncRequests=[];
const sandbox={exports:{},require(name){
  if(name==="@/lib/quote-total")return {quoteTotal:()=>({legado:false})};
  if(name==="@/lib/financeiro")return {calcularStatusFinanceiro:(total,pago)=>pago===0?"PENDENTE":pago>=total?"PAGO":"PARCIAL"};
  if(name==="@/lib/payment-methods"){
    const exports={};vm.runInNewContext(ts.transpileModule(readFileSync("lib/payment-methods.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});return exports;
  }
  if(name==="@/lib/order-stage-sync")return {sincronizarEtapaPedido:async(...args)=>{syncRequests.push(['etapa',...args.slice(1)]);}};
  if(name==="@/lib/order-reposicao-label")return {aplicarEtiquetaReposicaoPedido:async(...args)=>{syncRequests.push(['reposicao',...args.slice(1)]);}};
  throw Error("Import inesperado: "+name);
},Date};
vm.runInNewContext(compiled,sandbox,{filename:"orcamento-conversao.js"});
const {converterOrcamento}=sandbox.exports;
let testes=0;
async function caso(nome,{fase="ORCAMENTO",status="LAYOUT_APROVACAO",ativo=true,total=100,pago=0,ledger=0,forma="PIX",parcelas=1,desconto=0,erro=null}={}){
  syncRequests.length=0;const writes=[];
  const client={async query(sql,args=[]){
    if(sql.includes("FROM processos WHERE id=$1"))return {rowCount:ativo?1:0,rows:ativo?[{fase,status,numero:3000,valor_total:total,valor_pago:pago,desconto_total:desconto}]:[]};
    if(sql.includes("FROM pagamentos WHERE processo_id=$1"))return {rows:[{total:ledger}]};
    if(sql.includes("FROM processo_itens"))return {rows:[{total}]};
    if(sql.includes("UPDATE processos")||sql.includes("INSERT INTO processo_historico")){writes.push({sql,args});return {rowCount:1}};
    throw Error("SQL inesperado: "+sql);
  }};
  if(erro){await assert.rejects(()=>converterOrcamento(client,"pedido-ficticio","usuario-ficticio",forma,parcelas,false),new RegExp(erro));assert.equal(writes.length,0,nome+" não deve gravar");}
  else {const resultado=await converterOrcamento(client,"pedido-ficticio","usuario-ficticio",forma,parcelas,false);assert.equal(resultado.numero,3000);assert.equal(writes.length,2,nome+" registra conversão e histórico");assert.equal(writes[0].args[4],ledger);assert.equal(writes[0].args[5],ledger===0?"PENDENTE":ledger>=total?"PAGO":"PARCIAL");}
  assert.equal(syncRequests.length,erro?0:2,"Sincronização ocorre somente após conversão válida");
  console.log("OK:",nome);testes++;
}
await caso("Sem pagamento");
await caso("Pagamento parcial",{pago:60,ledger:60});
await caso("Quitado",{pago:100,ledger:100});
await caso("Orçamento inativo",{ativo:false,erro:"não encontrado"});
await caso("Orçamento cancelado",{status:"CANCELADA",erro:"cancelado"});
await caso("Saldo divergente",{pago:40,ledger:60,erro:"diverge"});
await caso("Pagamento excessivo",{pago:110,ledger:110,erro:"divergentes"});
await caso("Parcelamento inválido",{forma:"CARTAO",parcelas:4,erro:"inválido"});
await caso("Saldo um centavo divergente",{pago:59.99,ledger:60,erro:"diverge"});
await caso("Quitacao informada sem recebimento",{pago:100,ledger:0,erro:"diverge"});
await caso("Pagamento parcial com ledger zero",{pago:60,ledger:0,erro:"diverge"});
await caso("Pagamento exatamente igual ao total",{pago:100,ledger:100});
await caso("Pagamento excedente de um centavo",{pago:100.01,ledger:100.01,erro:"divergentes"});
await caso("Pagamento de um centavo registrado",{pago:0.01,ledger:0.01});
await caso("Pagamento de 99,99 registrado",{pago:99.99,ledger:99.99});
await caso("Cartao em tres parcelas",{pago:100,ledger:100,forma:"CARTAO",parcelas:3});
await caso("Cartao em uma parcela",{pago:100,ledger:100,forma:"CARTAO",parcelas:1});
await caso("Cartao em duas parcelas",{pago:100,ledger:100,forma:"CARTAO",parcelas:2});
await caso("Cartao em quatro parcelas bloqueado",{pago:100,ledger:100,forma:"CARTAO",parcelas:4,erro:"inválido"});
await caso("Pagamento parcial de 30 reais",{pago:30,ledger:30});
await caso("Pagamento parcial de 60 reais",{pago:60,ledger:60});
await caso("Divergencia negativa de um centavo",{pago:60,ledger:59.99,erro:"diverge"});
await caso("Pagamento maior que total com diferenca de dez centavos",{pago:100.1,ledger:100.1,erro:"divergentes"});
await caso("Cartao duas parcelas parcialmente recebido",{forma:"CARTAO",parcelas:2,pago:50,ledger:50});
await caso("Orcamento cancelado ainda que quitado",{status:"CANCELADA",pago:100,ledger:100,erro:"cancelado"});
await caso("Orcamento inativo ainda que quitado",{ativo:false,pago:100,ledger:100,erro:"não encontrado"});
await caso("Recebimento maior que cabecalho",{pago:59.99,ledger:60,erro:"diverge"});
await caso("PIX sem pagamento e parcela unica",{forma:"PIX",parcelas:1});
await caso("PIX quitado e parcela unica",{forma:"PIX",parcelas:1,pago:100,ledger:100});
await caso("Cartao duas parcelas quitado",{forma:"CARTAO",parcelas:2,pago:100,ledger:100});
await caso("Cartao tres parcelas parcial",{forma:"CARTAO",parcelas:3,pago:60,ledger:60});
await caso("Saldo negativo informado diverge",{pago:-0.01,ledger:0,erro:"diverge"});
await caso("Recebimentos acima do total",{pago:101,ledger:101,erro:"divergentes"});
console.log("TESTES_CONVERSAO_EXECUTAVEIS:",testes,"cenários aprovados");
