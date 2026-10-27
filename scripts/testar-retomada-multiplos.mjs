import fs from "node:fs";import vm from "node:vm";import assert from "node:assert/strict";import {stripTypeScriptTypes} from "node:module";
const strip=p=>stripTypeScriptTypes(fs.readFileSync(p,"utf8")).replace(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>"const {"+n+"}=mocks["+JSON.stringify(p)+"];").replace(/export /g,"");
const mocks={"@/lib/whatsapp-published-step-identity":{estruturaEtapaPublicada:()=>"",respostaInformativaPublicada:()=>null},"@/lib/whatsapp-explicit-input":{categoriaCatalogoExplicita:()=>null},"@/lib/whatsapp-flow-runtime":{},"@/lib/whatsapp-published-budget-data":{perguntasPublicadas:()=>""}};
const ctx={mocks};vm.createContext(ctx);vm.runInContext(strip("lib/whatsapp-published-response-plan.ts")+";this.plan=planejarRespostaEstrita;",ctx);
const resume={mocks:{"@/lib/whatsapp-published-step-identity":mocks["@/lib/whatsapp-published-step-identity"],"@/lib/whatsapp-published-response-plan":{planejarRespostaEstrita:ctx.plan}}};vm.createContext(resume);vm.runInContext(strip("lib/whatsapp-resume-inference.ts")+";this.infer=inferirEtapaRetomada;",resume);
const flow={disponivel:true,problemas:[],nodes:[
 {id:"start",type:"start"},{id:"primeira-mensagem",type:"customer"},
 {id:"escolher-categoria-produtos",type:"ai",text:"Escolha a categoria",choices:["Coletes","Shorts"]},
 {id:"catalogo-coletes",type:"catalog"},{id:"catalogo-shorts",type:"catalog"},
 {id:"pos-coletes",type:"ai",text:"Mensagem publicada de coletes",choices:[]},
 {id:"pos-shorts",type:"ai",text:"Mensagem publicada de shorts",choices:[]}
],edges:[
 {from:"start",to:"primeira-mensagem"},
 {from:"primeira-mensagem",to:"escolher-categoria-produtos",sourceHandle:"Gostaria de conhecer o catálogo de produtos."},
 {from:"escolher-categoria-produtos",to:"catalogo-coletes",sourceHandle:"Coletes"},
 {from:"escolher-categoria-produtos",to:"catalogo-shorts",sourceHandle:"Shorts"},
 {from:"catalogo-coletes",to:"pos-coletes",sourceHandle:"__default"},
 {from:"catalogo-shorts",to:"pos-shorts",sourceHandle:"__default"}
]};
const msg=t=>({direcao:"ENTRADA",tipo:"TEXT",texto:t});
const history=[msg("Bom dia"),msg("Gostaria de conhecer o catálogo"),msg("Tenho interesse em short e colete Básicos")];
const result=resume.infer(flow,{},history,{});
assert.equal(result.pendente,true);assert.equal(result.textoContexto,"Ver modelos de coletes e shorts");
const plan=ctx.plan(flow,result.estado,result.textoInicial,false,null,null,result.textoContexto);
assert.equal(plan.seguro,true);assert.deepEqual(Array.from(plan.passos,p=>p.tipo),["CATALOGO","CATALOGO","TEXTO"]);assert.deepEqual(Array.from(plan.passos.slice(0,2),p=>p.categoria),["COLETE","SHORT"]);assert.equal(plan.passos[2].texto,"Mensagem publicada de shorts");
const bad={...flow,edges:flow.edges.filter(e=>e.to!=="catalogo-shorts")};assert.ok(resume.infer(bad,{},history,{}).erro);
assert.ok(resume.infer(flow,{},[...history,msg("Não quero mais o catálogo")],{}).erro);
console.log("Retomada de catálogo em mensagens separadas e caminhos ambíguos verificada.");
