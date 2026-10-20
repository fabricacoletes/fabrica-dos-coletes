import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const modules = new Map();
function load(file, mocks={}){
 const source=fs.readFileSync(file,"utf8");
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 vm.runInNewContext(js,{exports,require(name){if(name in mocks)return mocks[name];throw Error("Dependência inesperada: "+name)},console},{filename:file});
 return exports;
}
const registros=[{id:"venda-1",numero:3000,equipe_empresa:"Time de teste"}];
let consultas=0;
const db={query:async (sql,params)=>{
 consultas++;
 assert.match(sql,/cliente_id=\$1/);
 assert.match(sql,/fase='VENDA'/);
 assert.equal(params[0],"cliente-de-teste");
 return {rows:registros.slice()};
}};
const repo=load("lib/whatsapp-reposicao-published-path.ts",{"@/lib/db":{db}});
const base={disponivel:true,nome:"Teste",publicado_em:null,problemas:[],
 nodes:[{id:"localizar-pedido-reposicao",type:"decision"},{id:"encontrada",type:"ai",text:"Compra localizada"},{id:"sem-venda",type:"ai",text:"Conferência humana"}],
 edges:[{id:"e1",from:"localizar-pedido-reposicao",to:"encontrada",label:"Encontrado",sourceHandle:"Encontrado"},
        {id:"e2",from:"localizar-pedido-reposicao",to:"sem-venda",label:"Não encontrado",sourceHandle:"Não encontrado"}]};
let checks=0;
const verify=(condition,name)=>{assert.ok(condition,name);checks++};
const encontrado=await repo.planejarTransicaoReposicao({clienteId:"cliente-de-teste",fluxo:base});
verify(encontrado.seguro===true&&encontrado.destino==="encontrada"&&encontrado.venda.numero===3000,"venda encontrada");
registros.length=0;
const ausente=await repo.planejarTransicaoReposicao({clienteId:"cliente-de-teste",fluxo:base});
verify(ausente.seguro===true&&ausente.destino==="sem-venda"&&ausente.venda===null,"sem venda");
const desidentificado=await repo.planejarTransicaoReposicao({clienteId:null,fluxo:base});
verify(desidentificado.seguro===false&&desidentificado.destino===null,"cliente sem identificação");
verify(consultas===2,"não consultar banco sem cliente");
for(const [name,edges] of [
 ["saida default",[{id:"d",from:"localizar-pedido-reposicao",to:"encontrada",label:null,sourceHandle:"__default"}]],
 ["destinos duplicados",base.edges.map(x=>({...x,to:"encontrada"}))],
 ["terceira saida",[...base.edges,{id:"terceira",from:"localizar-pedido-reposicao",to:"sem-venda",label:"__default",sourceHandle:"__default"}]]
]){
 verify(!repo.resolverCaminhoReposicaoPublicado({...base,edges},true).seguro,name);
}

// Proteções adicionais: nenhum destino implícito quando o fluxo é incompleto.
verify(!repo.resolverCaminhoReposicaoPublicado({...base,disponivel:false},true).seguro,"fluxo indisponivel");
verify(!repo.resolverCaminhoReposicaoPublicado({...base,nodes:base.nodes.filter(x=>x.id!=="encontrada")},true).seguro,"destino ausente");
verify(!repo.resolverCaminhoReposicaoPublicado({...base,edges:base.edges.map(x=>x.id==="e2"?{...x,label:"Encontrado",sourceHandle:"Encontrado"}:x)},false).seguro,"dois caminhos positivos");
verify(!repo.resolverCaminhoReposicaoPublicado({...base,edges:base.edges.map(x=>x.id==="e1"?{...x,label:"Encontrado",sourceHandle:"Não encontrado"}:x)},true).seguro,"rotulos contraditorios");
verify(repo.resolverCaminhoReposicaoPublicado(base,false).destino==="sem-venda","nao encontrado segue para conferencia");

console.log("REPOSICAO_SIMULADA_APROVADA:",checks,"cenários; consulta mock, nenhum pedido ou WhatsApp real alterado.");
