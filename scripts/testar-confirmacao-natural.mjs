import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import {stripTypeScriptTypes} from "node:module";
const s=stripTypeScriptTypes(fs.readFileSync("lib/whatsapp-published-response-plan.ts","utf8")).replace(/import[^;]+;/g,"").replace(/export /g,"");
const ctx={respostaInformativaPublicada:()=>null,categoriaCatalogoExplicita:()=>null,perguntasPublicadas:()=>""};
vm.createContext(ctx);vm.runInContext(s+";this.plan=planejarRespostaEstrita",ctx);
const flow={disponivel:true,problemas:[],nodes:[
 {id:"confirmar-dados-orcamento",type:"ai",choices:["Sim, pode gerar","Quero alterar"]},
 {id:"gerar-orcamento-pdf",type:"pdf"},
 {id:"enviar-orcamento-pronto",type:"ai",text:"Orçamento pronto"},
 {id:"perguntar-alteracao-orcamento",type:"ai",text:"O que alterar?"}
],edges:[
 {from:"confirmar-dados-orcamento",to:"gerar-orcamento-pdf",sourceHandle:"Sim, pode gerar"},
 {from:"confirmar-dados-orcamento",to:"perguntar-alteracao-orcamento",sourceHandle:"Quero alterar"},
 {from:"gerar-orcamento-pdf",to:"enviar-orcamento-pronto",sourceHandle:"__default"}
]};
const state={bloco_atual:"confirmar-dados-orcamento",aguardando_cliente:true};
for(const frase of ["Sim quero o orçamento","Sim","Sim, pode gerar","Sim, pode seguir com o orçamento","1"]){
 const p=ctx.plan(flow,state,frase,true);assert.equal(p.seguro,true,frase);assert.equal(p.passos[0].tipo,"ORCAMENTO_PDF");
}
for(const frase of ["Não quero o orçamento","Sim, quero alterar o orçamento","Sim quero o orçamento mas altere a quantidade","Quero o orçamento","2"]){
 const p=ctx.plan(flow,state,frase,true);assert.equal(p.passos.some(x=>x.tipo==="ORCAMENTO_PDF"),false,frase);
}
const duplicado={...flow,edges:[...flow.edges,{from:"confirmar-dados-orcamento",to:"gerar-orcamento-pdf",sourceHandle:"Sim, pode gerar"}]};
assert.equal(ctx.plan(duplicado,state,"Sim quero o orçamento",true).seguro,false);
console.log("Confirmações, alterações e ligações ambíguas verificadas.");
