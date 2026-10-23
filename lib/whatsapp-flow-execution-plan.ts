import type {FlowRuntimeSnapshot} from "@/lib/whatsapp-flow-runtime";
import {rotearMensagemNoFluxo} from "@/lib/whatsapp-dynamic-router";
import {normalizar} from "@/lib/whatsapp-flow-decision-dryrun";

export type EstadoFluxo={bloco_atual?:string;aguardando_cliente?:boolean;atualizado_em?:string;reiniciado_em?:string|Date|null};
export type PassoFluxo={id:string;tipo:string;titulo:string;texto:string|null;acao:"ENVIAR_TEXTO"|"ENVIAR_CATALOGO"|"AGUARDAR_CLIENTE"|"EXECUTOR_PENDENTE"};
export type PlanoFluxo={seguro:boolean;intencao:string;inicio:string|null;passos:PassoFluxo[];proximoEstado:EstadoFluxo;motivo:string};

const tiposAuto=new Set(["start","label"]);
export function planejarAtendimentoPublicado(mensagem:string,fluxo:FlowRuntimeSnapshot,estado:EstadoFluxo={},destinoValidado:string|null=null):PlanoFluxo{
 const rota=rotearMensagemNoFluxo(mensagem,fluxo,estado.bloco_atual||"");
 const vazio=(motivo:string):PlanoFluxo=>({seguro:false,intencao:rota.intencao,inicio:null,passos:[],proximoEstado:estado,motivo});
 if(!fluxo.disponivel)return vazio("Não existe fluxo publicado.");
 if(!destinoValidado && !rota.blocoId && !estado.aguardando_cliente)return vazio("Destino não identificado com segurança.");
 const byId=new Map(fluxo.nodes.map((n:any)=>[String(n.id),n]));
 // Interpreta escolhas do último bloco, inclusive números, sem inventar conexões.
 let destinoContextual:string|null=null;
 const anterior=estado.bloco_atual?byId.get(estado.bloco_atual):null;
 if(estado.aguardando_cliente && anterior?.type==="ai" && Array.isArray(anterior.choices)){
  const entrada=normalizar(mensagem);
  const opcoes=anterior.choices.filter((c:any)=>String(c).trim());
  const indice=/^[1-9]$/.test(entrada)?Number(entrada)-1:-1;
  const iguais=opcoes.filter((c:any)=>normalizar(String(c))===entrada);
  const opcao=iguais.length===1?iguais[0]:indice>=0&&indice<opcoes.length?opcoes[indice]:null;
  if(indice>=opcoes.length)return vazio("Número fora das opções disponíveis.");
  if(opcoes.length && !opcao && rota.intencao==="OUTRA")return vazio("Resposta não corresponde às opções publicadas.");
  if(opcao){
   const conexoes=fluxo.edges.filter((e:any)=>e.from===anterior.id&&(e.sourceHandle===opcao||e.label===opcao));
   if(conexoes.length!==1 || !byId.has(conexoes[0].to))return vazio("Opção sem conexão única e válida.");
   destinoContextual=conexoes[0].to;
  }
 }
 if(estado.aguardando_cliente && estado.bloco_atual && !anterior)return vazio("Estado aponta para bloco inexistente.");
 // Não reiniciar um fluxo com resposta incerta quando aguardamos uma escolha.
 if(estado.aguardando_cliente && anterior?.type==="ai" && anterior.choices?.length && !destinoContextual && rota.intencao==="OUTRA")return vazio("Escolha pendente.");
 const inicio=byId.get(destinoValidado||destinoContextual||rota.blocoId||"");
 if(!inicio||(!destinoValidado && !destinoContextual && rota.confianca!=="ALTA"))return vazio("Destino incerto ou ausente no fluxo publicado.");
 const passos:PassoFluxo[]=[],visitados=new Set<string>();
 let atual:any=inicio;
 let decisaoPendente:string|null=null;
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
  // Nunca escolher uma opção pelo cliente nem avançar automaticamente após
  // uma pergunta, ainda que exista uma única conexão cadastrada.
  if(Array.isArray(atual.choices)&&atual.choices.length>0)break;
  const saidas=fluxo.edges.filter((e:any)=>e.from===atual.id);
  if(saidas.length!==1||
     (saidas[0].sourceHandle&&saidas[0].sourceHandle!=="__default")||
     (saidas[0].label&&saidas[0].label!=="__default"))break;
  const proximo=byId.get(saidas[0].to);
  if(!proximo)break;
  // Não invalidar texto aprovado só porque a próxima ação depende
  // de consulta ou transferência humana. A decisão permanece pendente.
  if((proximo.type==="decision"||proximo.type==="human") && passos.some(p=>p.acao==="ENVIAR_TEXTO")){
   if(proximo.type==="decision")decisaoPendente=String(proximo.id);
   break;
  }
  atual=proximo;
 }
 const executoresPendentes=passos.filter(p=>p.acao==="EXECUTOR_PENDENTE");
 const seguro=executoresPendentes.length===0;
 return {seguro,intencao:rota.intencao,inicio:String(inicio.id),passos,
  proximoEstado:{bloco_atual:decisaoPendente||passos[passos.length-1]?.id,aguardando_cliente:passos.some(p=>p.acao==="AGUARDAR_CLIENTE" || (p.tipo==="ai" && Boolean(byId.get(p.id)?.choices?.length)))},
  motivo:seguro?"Plano derivado exclusivamente de blocos e conexões publicados; nenhuma mensagem enviada.":"Plano contém ação sem executor homologado: "+executoresPendentes.map(p=>p.id).join(", ")+"."};
}
