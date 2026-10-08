export type FlowEdgeFix={id:string;from:string;to:string;sourceHandle?:string|null;label?:string|null};
export type FlowNodeFix={id:string;type?:string;title?:string};
export type DraftFix={version?:number;nodes:FlowNodeFix[];edges:FlowEdgeFix[];[key:string]:unknown};
export type ResultadoFix={aplicavel:boolean;rascunho:DraftFix;removidas:FlowEdgeFix[];diagnosticos:string[];pendentes:string[]};
const normalizar=(v:string)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]+/g," ").trim();
const handle=(e:FlowEdgeFix)=>String(e.sourceHandle||"__default");

/**
 * Remove somente arestas comprovadamente redundantes/inseguras.
 * Não altera nós, mensagens, posições ou opções; não publica ou executa a IA.
 */
export function corrigirQuatroConectores(original:DraftFix):ResultadoFix{
 const nodes=original.nodes||[],edges=original.edges||[];
 const byId=new Map(nodes.map(n=>[n.id,n]));
 const remover=new Set<string>(),diagnosticos:string[]=[],pendentes:string[]=[];
 // Início é um nó sem decisões: se TODAS as ligações chegam ao mesmo
 // bloco, as portas antigas com rótulos diferentes são redundantes.
 // Jamais reduzir saídas que apontem para destinos diferentes.
 for(const n of nodes.filter(n=>n.type==="start"||normalizar(n.title||"")==="inicio")){
  const outgoing=edges.filter(e=>e.from===n.id);
  const destinos=[...new Set(outgoing.map(e=>e.to))];
  if(destinos.length>1){
   pendentes.push("Início possui destinos realmente distintos e precisa de condição explícita.");
   continue;
  }
  if(outgoing.length>1){
   const manter=outgoing.find(e=>handle(e)==="__default")||outgoing[0];
   for(const e of outgoing){
    if(e.id===manter.id)continue;
    remover.add(e.id);
    diagnosticos.push("Início: removida conexão redundante "+e.id+" → "+e.to);
   }
   diagnosticos.push("Início preserva uma única conexão para "+manter.to+".");
  }
 }
 // Orçamento: se um bloco de coleta tiver simultaneamente ligação para leitura
 // e atalho direto para GERAR, só o atalho é removido. Preservar leitura.
 for(const n of nodes.filter(n=>normalizar(n.title||"").includes("cliente informa dados do orcamento"))){
  const outgoing=edges.filter(e=>e.from===n.id);
  const validacao=outgoing.filter(e=>/ler dados|ler contexto|conferir|verificar/i.test(normalizar(byId.get(e.to)?.title||"")));
  const gerar=outgoing.filter(e=>/gerar orcamento|gerar pdf/i.test(normalizar(byId.get(e.to)?.title||"")));
  if(validacao.length&&gerar.length){
   for(const e of gerar){remover.add(e.id);diagnosticos.push("Orçamento: removido atalho "+e.id+" antes da conferência.");}
  }else if(gerar.length&&!validacao.length){
   pendentes.push("Cliente informa dados do orçamento não possui caminho de conferência; não alterado automaticamente.");
  }
 }
 // Follow-ups: remover retorno imediato para início apenas onde há destino
 // 72h já existente, sem impedir que um novo evento do cliente reabra o atendimento.
 for(const n of nodes.filter(n=>normalizar(n.title||"").includes("mensagem apos 24h"))){
  const outgoing=edges.filter(e=>e.from===n.id);
  const destino72=outgoing.some(e=>normalizar(byId.get(e.to)?.title||"").includes("mensagem apos 72h"));
  const retornoInicio=outgoing.filter(e=>byId.get(e.to)?.type==="start"||normalizar(byId.get(e.to)?.title||"")==="inicio"||normalizar(byId.get(e.to)?.title||"").includes("primeira mensagem do cliente"));
  if(destino72){
   for(const e of retornoInicio){remover.add(e.id);diagnosticos.push("Follow-up: removido retorno prematuro "+e.id+" ao início.");}
  }else if(retornoInicio.length){
   pendentes.push("Follow-up "+(n.title||n.id)+" não tem caminho 72h validado; não alterado.");
  }
 }
 const finalEdges=edges.filter(e=>!remover.has(e.id));
 // É importante não deixar conexões quebradas ou um bloco sem caminho.
 for(const e of finalEdges)if(!byId.has(e.from)||!byId.has(e.to))pendentes.push("Conexão órfã: "+e.id);
 const affected=nodes.filter(n=>finalEdges.filter(e=>e.from===n.id).length===0&&edges.some(e=>e.from===n.id));
 for(const n of affected)pendentes.push("Bloco sem saída após a correção: "+(n.title||n.id));
 return {aplicavel:pendentes.length===0,rascunho:{...original,nodes:original.nodes,edges:finalEdges},removidas:edges.filter(e=>remover.has(e.id)),diagnosticos,pendentes};
}
