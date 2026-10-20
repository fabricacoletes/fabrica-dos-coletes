import type {FlowRuntimeSnapshot} from "@/lib/whatsapp-flow-runtime";

const normalizar=(valor:string)=>String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
/** Examina somente conexoes publicadas. Nao escolhe um caminho por adivinhacao. */
export function resolverCaminhoReposicaoPublicado(fluxo:FlowRuntimeSnapshot,temVendaAnterior:boolean){
 const origem="localizar-pedido-reposicao";
 if(!fluxo.disponivel)return {seguro:false,origem,destino:null,motivo:"Fluxo nao publicado."};
 const bloco=fluxo.nodes.find(n=>n.id===origem);
 if(!bloco)return {seguro:false,origem,destino:null,motivo:"Bloco de localizacao ausente."};
 const saidas=fluxo.edges.filter(e=>e.from===origem);
 const candidatas=saidas.filter(e=>{
  const label=normalizar(String(e.label||e.sourceHandle||""));
  return temVendaAnterior
   ? /^(sim|encontrado|pedido encontrado|possui pedido|com pedido|localizado|existe pedido)$/.test(label)
   : /^(nao|não|nao encontrado|pedido nao encontrado|sem pedido|nao possui pedido|pedido inexistente)$/.test(label);
 });
 if(candidatas.length!==1)return {seguro:false,origem,destino:null,motivo:"Saida de reposicao nao identificada de forma unica.",opcoes:saidas.map(e=>e.label||e.sourceHandle||"")};
 const destino=fluxo.nodes.find(n=>n.id===candidatas[0].to);
 if(!destino)return {seguro:false,origem,destino:null,motivo:"Destino publicado inexistente."};
 return {seguro:true,origem,destino:String(destino.id),tipo:String(destino.type),motivo:"Transicao explicitamente conectada no publicado."};
}
