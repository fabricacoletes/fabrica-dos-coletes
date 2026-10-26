import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import {stripTypeScriptTypes} from "node:module";
const strip=p=>stripTypeScriptTypes(fs.readFileSync(p,"utf8")).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>"const {"+n+"}=mocks["+JSON.stringify(p)+"];").replace(/export /g,"");
const data={mocks:{}};vm.createContext(data);vm.runInContext(strip("lib/whatsapp-published-budget-data.ts")+";this.validate=validarColetaPublicada;this.summarize=resumirDadosPublicados;",data);
const form={mocks:{"@/lib/whatsapp-published-budget-data":{validarColetaPublicada:data.validate}}};vm.createContext(form);vm.runInContext(strip("lib/whatsapp-budget-form.ts")+";this.parse=coletaFormularioMultiplos;",form);
let chamadas=0;
const ext={process:{env:{}},mocks:{
 "@/lib/whatsapp-budget-form":{coletaFormularioMultiplos:form.parse},
 "@/lib/whatsapp-explicit-input":{coletaSimplesExplicita:()=>null,coletaFragmentadaExplicita:()=>null,coletaCotacaoExplicita:()=>null},
 "@/lib/whatsapp-ai-usage":{consultarOpenAiMedido:()=>{chamadas++;throw Error("não esperado")}},
 "@/lib/whatsapp-published-budget-data":{validarColetaPublicada:data.validate,resumirDadosPublicados:data.summarize}
}};vm.createContext(ext);vm.runInContext(strip("lib/whatsapp-published-budget-extract.ts")+";this.extract=extrairDadosOrcamentoPublicado;",ext);
const texto=["1️⃣ Nome e sobrenome do responsável: Cliente Exemplo","2️⃣ Produto(s) desejado(s) colete machão e short simples","3️⃣ Modelo (face única ou dupla face) colete dupla face short face unica","4️⃣ Quantidade de cada produto: 30 coletes 30 short"].join("\n");
const result=await ext.extract(["Ola","Boa tarde","2",texto]);
assert.equal(result.completo,true);assert.equal(result.dados.itens_orcamento.length,2);assert.equal(result.dados.itens_orcamento[1].quantidade,30);assert.equal(chamadas,0);
console.log("Integração da coleta aprovada; sem chamadas externas ou mensagens.");
