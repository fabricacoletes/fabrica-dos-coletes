import type { FlowRuntimeSnapshot } from "@/lib/whatsapp-flow-runtime";

/** Apenas textos e opções aprovados; sem continuação inventada ou anúncio de envio vazio. */
export function continuacaoCatalogoPublicado(fluxo:FlowRuntimeSnapshot,categorias:string[],enviadas:number){
  if(!fluxo.disponivel||enviadas<1||!categorias.length)return null;
  const ids:Record<string,string>={CAMISA:"pos-catalogo-camisas",COLETE:"pos-catalogo-coletes",SHORT:"pos-catalogo-shorts",ABADA:"pos-catalogo-abadas"};
  const blocos=[...new Set(categorias)].map(c=>fluxo.nodes.find(n=>n.id===ids[c]&&n.type==="ai"));
  if(blocos.some(n=>!n||!String(n.text||"").trim()))return null;
  const textos=blocos.map(n=>String(n.text).replace(/\\n/g,"\n").trim());
  const opcoes=[...new Set<string>(blocos.flatMap(n=>Array.isArray(n.choices)?n.choices.map(String).filter((x:string)=>x.trim()):[]))];
  return [...textos,...(opcoes.length?[opcoes.join("\n")]:[])].join("\n\n");
}
