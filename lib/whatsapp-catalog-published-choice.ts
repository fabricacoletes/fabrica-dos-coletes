import type { FlowRuntimeSnapshot } from "@/lib/whatsapp-flow-runtime";

export function resolverRespostaOrcamentoPosCatalogo(fluxo:FlowRuntimeSnapshot,entrada:string,ultimaSaida:string){
  const normal=(v:string)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  if(!["solicitar um orcamento","solicitar um orçamento"].includes(normal(entrada)))return null;
  const blocos=fluxo.nodes.filter(n=>/^pos-catalogo-(camisas|coletes|shorts|abadas)$/.test(n.id));
  const origem=blocos.find(n=>n.type==="ai"&&n.text&&String(ultimaSaida||"").includes(String(n.text).slice(0,45)));
  if(!origem)return null;
  const conexoes=fluxo.edges.filter(e=>e.from===origem.id&&normal(e.sourceHandle||e.label||"")===normal("Solicitar um orçamento"));
  if(conexoes.length!==1)return null;
  const destino=fluxo.nodes.find(n=>n.id===conexoes[0].to);
  if(destino?.type!=="ai"||!String(destino.text||"").trim())return null;
  return {texto:String(destino.text).replace(/\\n/g,"\n"),bloco:String(destino.id),origem:String(origem.id)};
}
