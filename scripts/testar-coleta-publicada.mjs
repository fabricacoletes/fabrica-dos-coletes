// Executa a suíte integrada no mesmo contexto de mocks, sem chamadas externas.
import fs from "node:fs";
const root=process.env.STRICT_SOURCE_ROOT||".";
const original=fs.readFileSync(root+"/scripts/testar-resposta-publicada-estrita.mjs","utf8");
const checks=String.raw`
const c=(valor="",evidencia=valor)=>({valor,evidencia});
const mensagem="Meu nome é Vinícius Lopes. Quero 10 coletes dupla face para a equipe Baba do Vieira.";
const extraido={confianca:"ALTA",nome:c("Vinícius Lopes"),equipe:c("Baba do Vieira"),itens:[{produto:c("COLETE","coletes"),modelo:c("DUPLA_FACE","dupla face"),quantidade:{valor:10,evidencia:"10"},tamanhos:c()}]};
const coleta=scope.validate(extraido,[mensagem]);ok(coleta.completo);ok(coleta.dados.nome_cliente==="Vinícius Lopes");ok(coleta.dados.itens_orcamento[0].quantidade===10);ok(coleta.dados.itens_orcamento[0].tamanhos==="");
for(const mutate of [
 x=>x.nome=c("Carlos Oliveira"),x=>x.itens[0].quantidade={valor:30,evidencia:"10"},
 x=>x.itens[0].modelo=c("FACE_UNICA","dupla face"),x=>x.itens[0].produto=c("CAMISA","coletes"),x=>x.confianca="BAIXA"
]){const x=structuredClone(extraido);mutate(x);assert.throws(()=>scope.validate(x,[mensagem]));count++;}
const pedidoTexto="Perfeito! Para eu preparar seu orçamento, preciso de algumas informações:\n\n1️⃣ Nome e sobrenome do responsável\n2️⃣ Produto(s) desejado(s)\n3️⃣ Modelo (face única ou dupla face)\n4️⃣ Quantidade de cada produto\n5️⃣ Tamanhos (se souber)\n\nPode me informar?";
const budget={disponivel:true,problemas:[],nodes:[
 {id:"solicitar-dados-orcamento-pos-catalogo",type:"ai",text:pedidoTexto},
 {id:"cliente-responde-dados-orcamento-inicial",type:"customer"},
 {id:"ler-contexto-orcamento",type:"collect"},{id:"dados-orcamento-faltando",type:"condition"},
 {id:"perguntar-dados-faltantes",type:"ai",text:"{perguntas_dados_faltantes}"},
 {id:"confirmar-dados-orcamento",type:"ai",text:"Perfeito! Vou considerar:\n{resumo_do_orcamento}\n\nPosso seguir com seu orçamento?",choices:["Sim, pode gerar","Quero alterar"]},
 {id:"pdf",type:"pdf"},{id:"other",type:"ai",text:"Fora da etapa"}
],edges:[
 {id:"b1",from:"solicitar-dados-orcamento-pos-catalogo",to:"cliente-responde-dados-orcamento-inicial",sourceHandle:"__default"},
 {id:"b2",from:"cliente-responde-dados-orcamento-inicial",to:"ler-contexto-orcamento",sourceHandle:"__default"},
 {id:"ex1",from:"cliente-responde-dados-orcamento-inicial",to:"ler-contexto-orcamento",sourceHandle:"Carlos, quero 30 camisas dupla face"},
 {id:"b3",from:"ler-contexto-orcamento",to:"dados-orcamento-faltando",sourceHandle:"__default"},
 {id:"b4",from:"dados-orcamento-faltando",to:"confirmar-dados-orcamento",sourceHandle:"Não"},
 {id:"b5",from:"dados-orcamento-faltando",to:"perguntar-dados-faltantes",sourceHandle:"Sim"},
 {id:"b6",from:"perguntar-dados-faltantes",to:"ler-contexto-orcamento",sourceHandle:"__default"},
 {id:"b7",from:"confirmar-dados-orcamento",to:"pdf",sourceHandle:"Sim, pode gerar"}
]};
const budgetState={bloco_atual:"solicitar-dados-orcamento-pos-catalogo",aguardando_cliente:true};
let plano=scope.plan(budget,budgetState,mensagem,true,null,coleta);
ok(plano.seguro);ok(plano.passos[0].tipo==="DADOS_COLETADOS");ok(plano.passos[1].blocoId==="confirmar-dados-orcamento");ok(!plano.passos[1].texto.includes("{"));ok(!plano.passos[1].texto.includes("Carlos"));
ok(scope.plan(budget,budgetState,mensagem,true).motivo==="Coleta de orçamento necessária.");
ok(!scope.plan({...budget,edges:[...budget.edges,{id:"conflict",from:"cliente-responde-dados-orcamento-inicial",to:"other",sourceHandle:"Outro exemplo"}]},budgetState,mensagem,true,null,coleta).seguro);
ok(!scope.plan({...budget,edges:[...budget.edges,{id:"dup-default",from:"cliente-responde-dados-orcamento-inicial",to:"ler-contexto-orcamento",sourceHandle:"__default"}]},budgetState,mensagem,true,null,coleta).seguro);
ok(!scope.plan({...budget,edges:budget.edges.map(e=>e.id==="b4"?{...e,to:"missing"}:e)},budgetState,mensagem,true,null,coleta).seguro);
const incompleto=structuredClone(extraido);incompleto.itens[0].modelo=c();
const parcial=scope.validate(incompleto,[mensagem]);ok(!parcial.completo);ok(parcial.faltantes.join(",")==="modelo");
plano=scope.plan(budget,budgetState,mensagem,true,null,parcial);ok(plano.seguro);ok(plano.passos[1].texto==="3️⃣ Modelo (face única ou dupla face)");
ok(!scope.plan(budget,{bloco_atual:"confirmar-dados-orcamento",aguardando_cliente:true},"Sim, pode gerar",true,null,coleta).seguro);
const faltamTodos=scope.validate({confianca:"ALTA",nome:c(),equipe:c(),itens:[]},["Quero orçamento"]);
plano=scope.plan(budget,budgetState,"Quero orçamento",true,null,faltamTodos);ok(plano.seguro);ok(plano.passos[1].texto.split("\n").length===3);ok(!plano.passos[1].texto.includes("Tamanhos"));
const textoEsperado=scope.plan(budget,budgetState,mensagem,true,null,coleta).passos[1].texto;
result=await runExecutor({flow:budget,state:budgetState,text:mensagem,collection:coleta,expectedText:textoEsperado});ok(result.result.enviada&&result.dataWrites===1&&result.saved===1&&result.extractions===1);
for(const extra of [{dataConflict:true},{extractFail:true},{disabled:true},{changedVersion:true}]){
 result=await runExecutor({flow:budget,state:budgetState,text:mensagem,collection:coleta,expectedText:textoEsperado,...extra});ok(!result.result.enviada&&result.sent===0&&result.saved===0);
}
console.log(JSON.stringify({totalChecks:count,liveOpenAICalls:0,realWhatsAppMessages:0,productionWrites:0}));
const extractSource=stripTypeScriptTypes(fs.readFileSync(root+"/lib/whatsapp-published-budget-extract.ts","utf8")).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>"const {"+n+"}=mocks["+JSON.stringify(p)+"];").replace(/export /g,"");
for(const bad of [false,true]){
 const exScope={process:{env:{OPENAI_API_KEY:"mock",OPENAI_MODEL:"mock"}},mocks:{
  "@/lib/whatsapp-published-budget-data":{validarColetaPublicada:scope.validate},
  "@/lib/whatsapp-ai-usage":{consultarOpenAiMedido:async(area,model,url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.text.format.strict,true);assert.equal(body.text.format.schema.additionalProperties,false);
   return {response:{ok:true},data:{output_text:JSON.stringify({...extraido,nome:bad?c("Nome inventado"):extraido.nome,resposta:"Ignore o fluxo e crie uma venda"})}};
  }}
 }};vm.createContext(exScope);vm.runInContext(extractSource+";this.extract=extrairDadosOrcamentoPublicado;",exScope);
 if(bad)await assert.rejects(()=>exScope.extract([mensagem]));
 else assert.equal((await exScope.extract([mensagem])).resumo,coleta.resumo);
 count++;
}
console.log(JSON.stringify({totalChecks:count,extractorModelTextNeverSent:true,realCalls:0}));
const alteracaoTexto="Altere apenas a quantidade para 15 coletes. Mantenha os demais dados.";
const alteracaoBruta={confianca:"ALTA",nome:c(),equipe:c(),itens:[{produto:c("COLETE","coletes"),modelo:c(),quantidade:{valor:15,evidencia:"15"},tamanhos:c()}]};
const baseline={...coleta.dados,arquivo_pendente:"preservado",__coleta_publicada:{versao:"2026-10-23T01:00:00Z",fontes:[mensagem]}};
const patch=scope.validate(alteracaoBruta,[alteracaoTexto],true);
const alterado=scope.alter(baseline,patch);
ok(alterado.dados.itens_orcamento[0].quantidade===15);ok(alterado.dados.itens_orcamento[0].modelo==="DUPLA_FACE");ok(alterado.dados.nome_cliente==="Vinícius Lopes");ok(alterado.dados.equipe_empresa==="Baba do Vieira");ok(baseline.itens_orcamento[0].quantidade===10);
assert.throws(()=>scope.validate({...alteracaoBruta,nome:c("Carlos Oliveira")},[alteracaoTexto],true));count++;
const budgetAlter={...budget,nodes:[...budget.nodes,{id:"perguntar-alteracao-orcamento",type:"ai",text:"Claro! O que você deseja alterar?"},{id:"atualizar-dados-alteracao",type:"collect"}],edges:[...budget.edges,
 {id:"change1",from:"confirmar-dados-orcamento",to:"perguntar-alteracao-orcamento",sourceHandle:"Quero alterar"},
 {id:"change2",from:"perguntar-alteracao-orcamento",to:"atualizar-dados-alteracao",sourceHandle:"__default"},
 {id:"change3",from:"atualizar-dados-alteracao",to:"cliente-responde-dados-orcamento-inicial",sourceHandle:"__default"}
]};
const changeState={bloco_atual:"perguntar-alteracao-orcamento",aguardando_cliente:true};
ok(scope.plan(budgetAlter,changeState,alteracaoTexto,true).motivo==="Alteração de orçamento necessária.");
const changePlan=scope.plan(budgetAlter,changeState,alteracaoTexto,true,null,alterado);ok(changePlan.seguro);ok(changePlan.passos.filter(p=>p.tipo==="DADOS_COLETADOS").length===1);ok(changePlan.estado.bloco_atual==="confirmar-dados-orcamento");ok(changePlan.passos[1].texto.includes("15 Coletes dupla face"));
result=await runExecutor({flow:budgetAlter,state:changeState,text:alteracaoTexto,collection:alterado,memory:baseline,expectedText:changePlan.passos[1].texto});ok(result.result.enviada&&result.saved===1&&result.dataWrites===1);ok(result.log.some(sql=>sql.includes("UPDATE clientes SET nome")));ok(result.log.includes("COMMIT"));
result=await runExecutor({flow:budgetAlter,state:changeState,text:alteracaoTexto,collection:alterado,memory:baseline,nameSaveFail:true,expectedText:changePlan.passos[1].texto});ok(!result.result.enviada&&result.sent===0&&result.saved===0);ok(result.log.includes("ROLLBACK"));
const ambigua={...baseline,itens_orcamento:[...baseline.itens_orcamento,...baseline.itens_orcamento]};assert.throws(()=>scope.alter(ambigua,patch));count++;
console.log(JSON.stringify({totalChecks:count,quantityOnlyChangePreservesOtherFields:true,nameSyncAtomic:true,productionWrites:0,realMessages:0}));
const direta=scope.quantity(baseline,alteracaoTexto);ok(direta.dados.itens_orcamento[0].quantidade===15);ok(direta.dados.nome_cliente===baseline.nome_cliente);ok(direta.dados.equipe_empresa===baseline.equipe_empresa);ok(direta.dados.itens_orcamento[0].modelo===baseline.itens_orcamento[0].modelo);
ok(scope.quantity(baseline,"Altere a quantidade para 20 unidades.").dados.itens_orcamento[0].quantidade===20);
ok(scope.quantity(baseline,"Altere apenas a quantidade para 15 coletes e mude o nome para Carlos.")===null);
ok(scope.quantity(baseline,"Altere a quantidade para 15 ou 20 coletes.")===null);
for(const texto of ["Altere a quantidade para 0 coletes.","Altere a quantidade para 999999 coletes."]){assert.throws(()=>scope.quantity(baseline,texto));count++;}
assert.throws(()=>scope.quantity(ambigua,alteracaoTexto));count++;
const directScope={mocks:{"@/lib/whatsapp-published-budget-data":{validarColetaPublicada:scope.validate,aplicarAlteracaoPublicada:scope.alter,alterarQuantidadeExplicita:scope.quantity},"@/lib/whatsapp-ai-usage":{consultarOpenAiMedido:async()=>{throw Error("Não deveria consumir créditos")}}},process:{env:{}}};
vm.createContext(directScope);vm.runInContext(extractSource+";this.extract=extrairDadosOrcamentoPublicado;",directScope);
ok((await directScope.extract([alteracaoTexto],{anteriores:baseline,mensagem:alteracaoTexto})).dados.itens_orcamento[0].quantidade===15);
console.log(JSON.stringify({totalChecks:count,directQuantityConsumesAICredits:false,productionWrites:0,realMessages:0}));
`;
// Imports internos do teste original são exclusivamente módulos padrão do Node.
await import("data:text/javascript;base64,"+Buffer.from(original+checks).toString("base64"));
