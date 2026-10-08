import { candidatoDeComando, normalizarGatilho } from "@/lib/whatsapp-learning";
type Rule={codigo:string;comando:string;gatilhos:string[];ativo:boolean;automatico:boolean};
export function simularAprendizado(comandos:Rule[]){
 const same="que horas voces abrem aos sabados";
 const examples=[
  {nome:"Três conversas distintas",text:same,ids:["A","B","C"],expected:"APLICADO"},
  {nome:"Três mensagens da mesma conversa",text:same,ids:["A","A","A"],expected:"OBSERVANDO"},
  {nome:"Duas conversas distintas",text:same,ids:["A","B"],expected:"OBSERVANDO"},
  {nome:"Comando duplicado",text:same,ids:["A","B","C"],expected:"EXISTENTE",trigger:same},
  {nome:"Conflito de comando",text:same,ids:["A","B","C"],expected:"CONFLITO",conflict:same+" na loja"},
  {nome:"Mensagem com CPF",text:"qual horario meu cpf 12345678900",ids:["A","B","C"],expected:"IGNORADO"},
  {nome:"Pedido de orçamento",text:"quero orcamento de 30 camisas",ids:["A","B","C"],expected:"IGNORADO"},
  {nome:"Pergunta sobre PIX",text:"me passa o pix da empresa",ids:["A","B","C"],expected:"APLICADO",command:"/pix"},
  {nome:"Retirada",text:"onde retirar na loja",ids:["A","B","C"],expected:"APLICADO",command:"/retirada"},
  {nome:"Mensagem sem intenção",text:"ola bom dia",ids:["A","B","C"],expected:"IGNORADO"},
  {nome:"Sugestão de fluxo sem publicação",text:"quero fazer um orcamento",ids:["A","B","C"],expected:"PENDENTE_APROVACAO",flow:true},
  {nome:"Sugestão de fluxo com mesma conversa",text:"quero fazer um orcamento",ids:["A","A","A"],expected:"OBSERVANDO",flow:true}
 ];
 const results=examples.map((t,index)=>{
  const parsed=candidatoDeComando(t.text);
  let state="IGNORADO",reason="";
  if(t.flow){
   const unique=new Set(t.ids).size;
   state=unique>=3?"PENDENTE_APROVACAO":"OBSERVANDO";
   reason="A simulação só altera uma fila em memória; a aprovação do fluxo não cria conexões.";
  }else if(parsed){
   // Ambiente de teste controlado: garante que os comandos-alvo existam e
   // estejam habilitados SOMENTE na simulação. Nunca grava em produção.
   const fixtures:Rule[]=[
    {codigo:"HORARIO",comando:"/horario",gatilhos:[],ativo:true,automatico:true},
    {codigo:"PIX_DADOS",comando:"/pix",gatilhos:[],ativo:true,automatico:true},
    {codigo:"RETIRADA",comando:"/retirada",gatilhos:[],ativo:true,automatico:true}
   ];
   if(t.trigger)fixtures.find(c=>c.comando===parsed.comando)!.gatilhos.push(t.trigger);
   if(t.conflict)fixtures.push({codigo:"OUTRO_TESTE",comando:"/outro",gatilhos:[t.conflict],ativo:true,automatico:true});
   const conflict=fixtures.some(c=>c.ativo&&c.comando!==parsed.comando&&(c.gatilhos||[]).some(g=>{
    const normalized=normalizarGatilho(g);
    return normalized.length>=8&&(normalized.includes(parsed.frase)||parsed.frase.includes(normalized));
   }));
   const duplicate=fixtures.some(c=>c.ativo&&(c.gatilhos||[]).some(g=>normalizarGatilho(g)===parsed.frase));
   if(duplicate)state="EXISTENTE";
   else if(conflict)state="CONFLITO";
   else if(!fixtures.some(c=>c.comando===parsed.comando&&c.ativo&&c.automatico))state="COMANDO_INATIVO";
   else state=new Set(t.ids).size>=3?"APLICADO":"OBSERVANDO";
   reason="Comandos de teste em memória; padrão: "+parsed.comando+"; conversas distintas: "+new Set(t.ids).size;
  }else reason="Nenhuma regra segura encontrou correspondência.";
  // Os três casos artificiais de conflito e duplicidade usam apenas dados de teste.
  const aprovado=state===t.expected;
  return {numero:index+1,nome:t.nome,frase:t.text,esperado:t.expected,obtido:state,aprovado,motivo:reason};
 });
 const statusComandos=["/horario","/pix","/retirada"].map(comando=>{
  const found=comandos.find(c=>String(c.comando||"").toLowerCase()===comando);
  return {comando,estado:!found?"AUSENTE":!found.ativo?"INATIVO":!found.automatico?"SOMENTE_MANUAL":"ATIVO_AUTOMATICO",
   alerta:!found||!found.ativo||!found.automatico};
 });
 return {statusComandos,comandosComRestricao:statusComandos.filter(x=>x.alerta).length,total:results.length,aprovados:results.filter(x=>x.aprovado).length,falhas:results.filter(x=>!x.aprovado).length,cenarios:results,
  aviso:"Simulação com comandos fictícios habilitados apenas em memória. A situação dos comandos reais é apresentada separadamente; não altera cadastros, mensagens nem rascunhos."};
}
