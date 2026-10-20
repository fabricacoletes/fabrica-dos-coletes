import type {FlowRuntimeSnapshot} from "@/lib/whatsapp-flow-runtime";
import {db} from "@/lib/db";

const normalizar=(valor:string)=>String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
/** Examina somente conexoes publicadas. Nao escolhe um caminho por adivinhacao. */
export function resolverCaminhoReposicaoPublicado(fluxo:FlowRuntimeSnapshot,temVendaAnterior:boolean){
 const origem="localizar-pedido-reposicao";
 if(!fluxo.disponivel)return {seguro:false,origem,destino:null,motivo:"Fluxo nao publicado."};
 const bloco=fluxo.nodes.find(n=>n.id===origem);
 if(!bloco)return {seguro:false,origem,destino:null,motivo:"Bloco de localizacao ausente."};
 const saidas=fluxo.edges.filter(e=>e.from===origem);
 const candidatas=saidas.filter(e=>{
  const rotulos=[e.label,e.sourceHandle].filter(Boolean).map(v=>normalizar(String(v)));
  return rotulos.some(label=>temVendaAnterior
   ? /^(sim|encontrado|pedido encontrado|possui pedido|com pedido|localizado|existe pedido)$/.test(label)
   : /^(nao|nao encontrado|pedido nao encontrado|sem pedido|nao possui pedido|pedido inexistente)$/.test(label));
 });
 // Os dois resultados devem possuir ramificacoes distintas e unicas.
 const positivos=saidas.filter(e=>[e.label,e.sourceHandle].some(v=>/^(sim|encontrado|pedido encontrado|possui pedido|com pedido|localizado|existe pedido)$/.test(normalizar(String(v||"")))));
 const negativos=saidas.filter(e=>[e.label,e.sourceHandle].some(v=>/^(nao|nao encontrado|pedido nao encontrado|sem pedido|nao possui pedido|pedido inexistente)$/.test(normalizar(String(v||"")))));
 if(positivos.length!==1||negativos.length!==1||positivos[0].id===negativos[0].id||positivos[0].to===negativos[0].to||saidas.length!==2)
  return {seguro:false,origem,destino:null,motivo:"Ambas as saidas devem existir e apontar a destinos distintos.",opcoes:saidas.map(e=>e.label||e.sourceHandle||"")};
 if(candidatas.length!==1)return {seguro:false,origem,destino:null,motivo:"Saida de reposicao nao identificada de forma unica.",opcoes:saidas.map(e=>e.label||e.sourceHandle||"")};
 const destino=fluxo.nodes.find(n=>n.id===candidatas[0].to);
 if(!destino)return {seguro:false,origem,destino:null,motivo:"Destino publicado inexistente."};
 return {seguro:true,origem,destino:String(destino.id),tipo:String(destino.type),motivo:"Transicao explicitamente conectada no publicado."};
}

/** Consulta somente vendas ativas do próprio cliente, sem criar orçamento ou enviar WhatsApp. */
export async function consultarVendaAnteriorReposicao(clienteId:string,fluxo:FlowRuntimeSnapshot){
 if(!clienteId)return {seguro:false,venda:null,caminho:resolverCaminhoReposicaoPublicado(fluxo,false),motivo:"Cliente ainda não identificado."};
 const r=await db.query(`SELECT id,numero,equipe_empresa
 FROM processos WHERE cliente_id=$1 AND ativo=true AND fase='VENDA'
 ORDER BY COALESCE(data_fechamento,data_criacao) DESC,numero DESC LIMIT 1`,[clienteId]);
 const venda=r.rows[0]??null;
 const caminho=resolverCaminhoReposicaoPublicado(fluxo,Boolean(venda));
 return {seguro:caminho.seguro,venda,caminho,motivo:caminho.motivo};
}

/** Localiza um caminho autorizado por uma venda anterior, sem deduzir destino do texto. */
export async function planejarTransicaoReposicao(args:{clienteId:string|null;fluxo:FlowRuntimeSnapshot}){
 if(!args.clienteId)return {seguro:false,venda:null,destino:null,motivo:"Cliente não identificado; conferência humana necessária."};
 const consulta=await consultarVendaAnteriorReposicao(args.clienteId,args.fluxo);
 if(!consulta.seguro||!consulta.caminho.destino)return {...consulta,seguro:false,destino:null};
 const destino=args.fluxo.nodes.find(n=>n.id===consulta.caminho.destino);
 if(!destino)return {...consulta,seguro:false,destino:null,motivo:"Destino inexistente no publicado."};
 // Envio é sempre responsabilidade do executor de mensagens autorizadas.
 return {...consulta,seguro:true,destino:String(destino.id)};
}
