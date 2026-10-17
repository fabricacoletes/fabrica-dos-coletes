import type {FlowRuntimeSnapshot} from "@/lib/whatsapp-flow-runtime";
import {rotearMensagemNoFluxo} from "@/lib/whatsapp-dynamic-router";

export type EstadoFluxo={bloco_atual?:string;aguardando_cliente?:boolean;atualizado_em?:string};
export type PassoFluxo={id:string;tipo:string;titulo:string;texto:string|null;acao:"ENVIAR_TEXTO"|"ENVIAR_CATALOGO"|"AGUARDAR_CLIENTE"|"EXECUTOR_PENDENTE"};
export type PlanoFluxo={seguro:boolean;intencao:string;inicio:string|null;passos:PassoFluxo[];proximoEstado:EstadoFluxo;motivo:string};

const tiposAuto=new Set(["start","label"]);
export function planejarAtendimentoPublicado(mensagem:string,fluxo:FlowRuntimeSnapshot,estado:EstadoFluxo={}):PlanoFluxo{
 const rota=rotearMensagemNoFluxo(mensagem,fluxo,estado.bloco_atual||"");
 const vazio=(motivo:string):PlanoFluxo=>({seguro:false,intencao:rota.intencao,inicio:null,passos:[],proximoEstado:estado,motivo});
 if(!fluxo.disponivel)return vazio("Não existe fluxo publicado.");
 if(rota.confianca!=="ALTA"||!rota.blocoId)return vazio("Destino não identificado com segurança.");
 const byId=new Map(fluxo.nodes.map((n:any)=>[String(n.id),n]));
 const inicio=byId.get(rota.blocoId);
 if(!inicio)return vazio("O bloco de destino não existe no fluxo publicado.");
 const passos:PassoFluxo[]=[],visitados=new Set<string>();
 let atual:any=inicio;
 for(let i=0;i<12&&atual;i++){
  if(visitados.has(String(atual.id)))return vazio("Ciclo de fluxo detectado.");
  visitados.add(String(atual.id));
  const tipo=String(atual.type),txt=String(atual.text||"").trim();
  const acao:PassoFluxo["acao"]=tipo==="ai"&&txt?"ENVIAR_TEXTO":
   tipo==="catalog"?"ENVIAR_CATALOGO":
   tipo==="customer"?"AGUARDAR_CLIENTE":"EXECUTOR_PENDENTE";
  if(tipo==="ai"&&!txt)return vazio("Bloco de mensagem sem texto aprovado.");
  passos.push({id:String(atual.id),tipo,titulo:String(atual.title||""),texto:acao==="ENVIAR_TEXTO"?txt:null,acao});
  // Decisões, condições e operações sensíveis não avançam implicitamente.
  if(!tiposAuto.has(tipo)&&tipo!=="ai"&&tipo!=="catalog")break;
  const saidas=fluxo.edges.filter((e:any)=>e.from===atual.id);
  if(saidas.length!==1||saidas[0].sourceHandle&&saidas[0].sourceHandle!=="__default")break;
  const proximo=byId.get(saidas[0].to);
  if(!proximo)break;
  atual=proximo;
 }
 return {seguro:true,intencao:rota.intencao,inicio:rota.blocoId,passos,
  proximoEstado:{bloco_atual:passos[passos.length-1]?.id,aguardando_cliente:passos.some(p=>p.acao==="AGUARDAR_CLIENTE")},
  motivo:"Plano derivado exclusivamente de blocos e conexões publicados; nenhuma mensagem enviada."};
}
