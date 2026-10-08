import { decidirFluxo, type Contexto, type Intencao } from "@/lib/whatsapp-flow-decision-dryrun";

// Testes em memória: os campos "dados" são fatos simulados do roteiro, não resultados
// de extração por OpenAI, WhatsApp ou parser de produção.
type T={fala:string;esperado:Intencao;etapa?:string;dados?:Contexto["dados"];deveLiberar?:boolean;respondeu?:boolean};
type R={nome:string;turnos:T[]};
const completo={nome_cliente:"Cliente Teste",itens_orcamento:[{descricao:"Camisa dupla face",modelo:"dupla face",quantidade:20}]};
const incompleto={nome_cliente:"Cliente Teste",itens_orcamento:[{descricao:"Camisa",quantidade:20}]};
const nenhuma={nome_cliente:"Cliente Teste",itens_orcamento:[]};
const inicio=(fala:string,esperado:Intencao):T=>({fala,esperado,etapa:"início",dados:nenhuma});
const confirmar=(dados:Contexto["dados"],deveLiberar:boolean):T=>({fala:"Sim pode gerar",esperado:"CONFIRMACAO",etapa:"confirmação do orçamento",dados,deveLiberar});
const definir=(nome:string,falas:T[]):R=>({nome,turnos:falas});
export const roteiros:R[]=[
 definir("01. Saudação e orçamento",[inicio("Oi","SAUDACAO"),inicio("Quero um orçamento","ORCAMENTO"),confirmar(completo,true)]),
 definir("02. Saudação matinal e orçamento",[inicio("Bom dia","SAUDACAO"),inicio("Preciso orçar 30 camisas","ORCAMENTO"),confirmar(completo,true)]),
 definir("03. Orçamento direto de coletes",[inicio("Quanto custam 20 coletes?","ORCAMENTO"),confirmar(incompleto,false)]),
 definir("04. Dois produtos em orçamento",[inicio("Quero 20 camisas e 20 shorts","ORCAMENTO"),confirmar(nenhuma,false)]),
 definir("05. Orçamento em PDF",[inicio("Preciso de um orçamento em PDF","ORCAMENTO"),confirmar(completo,true)]),
 definir("06. Confirmação antes dos dados",[inicio("Quero um orçamento","ORCAMENTO"),confirmar(nenhuma,false)]),
 definir("07. Falta modelo de camisa",[inicio("Quero 20 camisas","ORCAMENTO"),confirmar(incompleto,false)]),
 definir("08. Falta quantidade",[inicio("Preciso de um orçamento","ORCAMENTO"),{...confirmar({nome_cliente:"Teste",itens_orcamento:[{descricao:"Camisa dupla face",quantidade:0}]},false)}]),
 definir("09. Falta nome do responsável",[inicio("Quero um orçamento","ORCAMENTO"),confirmar({nome_cliente:"",itens_orcamento:completo.itens_orcamento},false)]),
 definir("10. Todos os dados informados",[inicio("Quero um orçamento","ORCAMENTO"),confirmar(completo,true)]),
 definir("11. Catálogo geral",[inicio("Quero conhecer os produtos","CATALOGO"),inicio("Tenho uma dúvida","DUVIDA")]),
 definir("12. Mostrar camisas",[inicio("Me mostra as camisas","CATALOGO"),inicio("Quero um orçamento","ORCAMENTO")]),
 definir("13. Mostrar coletes",[inicio("Quero ver coletes","CATALOGO"),inicio("Quero um orçamento","ORCAMENTO")]),
 definir("14. Mostrar shorts",[inicio("Quero ver shorts","CATALOGO"),inicio("Quero um orçamento","ORCAMENTO")]),
 definir("15. Mostrar abadás",[inicio("Quero catálogo completo","CATALOGO"),inicio("Quero um orçamento","ORCAMENTO")]),
 definir("16. Reposição direta",[inicio("Preciso de reposição","REPOSICAO"),inicio("Tenho um pedido anterior","REPOSICAO")]),
 definir("17. Repor camisas",[inicio("Quero repor duas camisas","REPOSICAO"),inicio("Quero um orçamento","ORCAMENTO")]),
 definir("18. Pedido anterior",[inicio("Tenho um pedido anterior","REPOSICAO"),inicio("Preciso de reposição","REPOSICAO")]),
 definir("19. Pedido de atendente",[inicio("Quero falar com atendente","HUMANO"),inicio("Tenho uma dúvida","DUVIDA")]),
 definir("20. Pedido de pessoa",[inicio("Quero uma pessoa","HUMANO"),inicio("Quero um orçamento","ORCAMENTO")]),
 definir("21. Horário não transfere",[inicio("Qual o horário de atendimento?","DUVIDA"),inicio("Quero falar com atendente","HUMANO")]),
 definir("22. PIX durante negociação",[inicio("Quero um orçamento","ORCAMENTO"),inicio("Qual a chave PIX?","PIX")]),
 definir("23. Comprovante",[inicio("Qual a chave PIX?","PIX"),inicio("Segue comprovante","COMPROVANTE")]),
 definir("24. Dúvida dupla face",[inicio("Tenho uma dúvida","DUVIDA"),inicio("Face única ou dupla face?","DUVIDA")]),
 definir("25. Cliente muda de intenção",[inicio("Quero conhecer os produtos","CATALOGO"),inicio("Quero um orçamento","ORCAMENTO")]),
 definir("26. Alteração no orçamento",[inicio("Quero um orçamento","ORCAMENTO"),{fala:"Quero alterar",esperado:"ALTERACAO",etapa:"confirmação do orçamento",dados:completo},confirmar(completo,true)]),
 definir("27. Confirmação fora de contexto",[{fala:"Sim pode gerar",esperado:"OUTRA",etapa:"início",dados:completo,deveLiberar:false},inicio("Quero um orçamento","ORCAMENTO")]),
 definir("28. Alteração fora de contexto",[{fala:"Quero alterar",esperado:"OUTRA",etapa:"início",dados:completo},inicio("Quero um orçamento","ORCAMENTO")]),
 definir("29. Resposta cancela follow-up",[{...inicio("Quero um orçamento","ORCAMENTO"),respondeu:true},{...confirmar(completo,true),respondeu:true}]),
 definir("30. Sem resposta não cancela follow-up",[{...inicio("Quero um orçamento","ORCAMENTO"),respondeu:false},{...confirmar(incompleto,false),respondeu:false}])
];
export function testarConversasCompletas(){
 const casos=roteiros.map((r,i)=>{
  // Contexto de atendimento fica em memória durante todas as mensagens do roteiro.
  // Fatos são fornecidos pelo cenário; não afirmamos que a IA os extraiu.
  const contexto:Contexto={etapa:"início",dados:undefined,clienteRespondeu:false};
  const turnos=r.turnos.map((t,j)=>{
   if(t.etapa!==undefined)contexto.etapa=t.etapa;
   if(t.dados!==undefined)contexto.dados=t.dados;
   if(t.respondeu!==undefined)contexto.clienteRespondeu=t.respondeu;
   const result=decidirFluxo(t.fala,contexto);
   const classifica=result.intencao===t.esperado;
   const gera=t.deveLiberar===undefined||(!result.bloquearGeracao===t.deveLiberar);
   const followup=t.respondeu===undefined||result.followupCancelado===t.respondeu;
   return {passou:classifica&&gera&&followup,numero:j+1,mensagem:t.fala,esperado:t.esperado,identificado:result.intencao,
     acao:result.proximaAcao,liberacaoCorreta:gera,followupCorreto:followup,camposFaltantes:result.camposFaltantes,
     motivo:result.motivo};
  });
  return {numero:i+1,nome:r.nome,resultado:turnos.every(t=>t.passou)?"APROVADO":"REVISAR",turnos};
 });
 return {tipo:"dialogos_com_contexto_simulado",total:casos.length,aprovados:casos.filter(c=>c.resultado==="APROVADO").length,
  revisar:casos.filter(c=>c.resultado==="REVISAR").length,turnos:casos.reduce((n,c)=>n+c.turnos.length,0),casos,
  limitacoes:"Contexto preservado entre turnos, com fatos estruturados fornecidos pelos roteiros. Não comprova extração pela OpenAI, ações do ERP, mensagens reais, timers, transição entre blocos ou geração de PDF."};
}
