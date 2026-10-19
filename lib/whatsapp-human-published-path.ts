import type { FlowRuntimeSnapshot } from "@/lib/whatsapp-flow-runtime";

const norm=(v:string)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();

/** Resolve apenas pedidos explícitos de atendente, nunca consultas de horário. */
export function resolverAtendentePublicado(fluxo:FlowRuntimeSnapshot,mensagem:string,dentroHorario:boolean){
  if(!fluxo.disponivel)return null;
  const txt=norm(mensagem);
  if(/\b(horario|horarios|funcionamento|que horas|aberto|abrem|fecham)\b/.test(txt))return null;
  const entrada=fluxo.edges.find(e=>e.to==="verificar-horario-atendimento-humano"&&
    (e.from==="boas-vindas"||e.from==="primeira-mensagem")&&
    norm(e.label||e.sourceHandle||"")===txt);
  const pedidoExplicito= /\b(falar|conversar|chamar|chama|quero|preciso)\b/.test(txt)&&
    /\b(atendente|consultor|vendedor|pessoa|taina|humano)\b/.test(txt);
  if(!entrada&&!pedidoExplicito)return null;
  const no=new Map(fluxo.nodes.map(n=>[n.id,n]));
  const opcao=dentroHorario?"dentro do horario":"fora do horario";
  const escolha=fluxo.edges.find(e=>e.from==="verificar-horario-atendimento-humano"&&norm(e.label||e.sourceHandle||"")===opcao);
  const resposta=escolha?no.get(escolha.to):null;
  const a=resposta?fluxo.edges.find(e=>e.from===resposta.id):null;
  const operador=a?no.get(a.to):null;
  const b=operador?fluxo.edges.find(e=>e.from===operador.id):null;
  const fim=b?no.get(b.to):null;
  if(resposta?.type!=="ai"||!resposta.text||operador?.type!=="human"||fim?.type!=="finish")return null;
  return {texto:String(resposta.text),bloco:String(resposta.id),operacao:String(operador.title),destino:String(fim.title)};
}
