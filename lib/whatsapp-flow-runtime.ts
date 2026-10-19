import { db } from "@/lib/db";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";

export type FlowRuntimeSnapshot={
  disponivel:boolean;
  nome:string|null;
  publicado_em:string|null;
  nodes:Array<any>;
  edges:Array<any>;
  problemas:Array<string>;
};

export async function obterFluxoPublicadoParaIA():Promise<FlowRuntimeSnapshot>{
  await ensureWhatsappFlowSchema();
  const r=await db.query(
    "SELECT nome,publicado,publicado_em FROM whatsapp_fluxos WHERE id=1 LIMIT 1"
  );
  const row=r.rows[0]??{};
  const pub=row.publicado;
  if(!pub||!Array.isArray(pub.nodes)||!Array.isArray(pub.edges)||!pub.nodes.length){
    return {disponivel:false,nome:row.nome??null,publicado_em:row.publicado_em??null,nodes:[],edges:[],problemas:["Fluxo ainda não publicado."]};
  }

  const nodes:Array<{id:string;type:string;title:string;text:string;choices:string[];examples:string[];instruction:string|null}>=pub.nodes.map((n:any)=>({
    id:String(n.id),
    type:String(n.type),
    title:String(n.title||""),
    text:String(n.text||""),
    choices:Array.isArray(n.choices)?n.choices.map(String):[],
    examples:Array.isArray(n.examples)?n.examples.map(String):[],
    instruction:n.instruction?String(n.instruction):null
  }));
  const edges:Array<{id:string;from:string;to:string;label:string|null;sourceHandle:string|null}>=pub.edges.map((e:any)=>({
    id:String(e.id),
    from:String(e.from),
    to:String(e.to),
    label:e.label?String(e.label):null,
    sourceHandle:e.sourceHandle?String(e.sourceHandle):null
  }));

  const nodeIds=new Set(nodes.map(n=>n.id));
  const problemas:string[]=[];
  const incoming=new Map<string,number>(nodes.map(n=>[n.id,0] as [string,number]));
  const outgoing=new Map<string,number>(nodes.map(n=>[n.id,0] as [string,number]));
  for(const e of edges){
    if(!nodeIds.has(e.from)||!nodeIds.has(e.to)){
      problemas.push("Conexão "+e.id+" aponta para bloco inexistente.");
      continue;
    }
    incoming.set(e.to,(incoming.get(e.to)||0)+1);
    outgoing.set(e.from,(outgoing.get(e.from)||0)+1);
    const origem=nodes.find(n=>n.id===e.from);
    if(origem?.choices?.length&&e.sourceHandle&&e.sourceHandle!=="__default"&&!origem.choices.includes(e.sourceHandle)){
      problemas.push("Conexão "+e.id+" usa opção inexistente em "+origem.title+".");
    }
  }
  for(const n of nodes){
    if(n.type!=="start"&&(incoming.get(n.id)||0)===0)problemas.push('Bloco "'+n.title+'" sem entrada.');
    if(n.type!=="finish"&&(outgoing.get(n.id)||0)===0)problemas.push('Bloco "'+n.title+'" sem saída.');
    for(const choice of n.choices||[]){
      const ok=edges.some(e=>e.from===n.id&&(e.sourceHandle===choice||e.label===choice));
      if(!ok)problemas.push('Opção "'+choice+'" do bloco "'+n.title+'" sem conexão.');
    }
  }

  return {
    disponivel:true,
    nome:row.nome??"Fluxo principal",
    publicado_em:row.publicado_em??null,
    nodes,
    edges,
    problemas:[...new Set(problemas)]
  };
}


export function resolverEncaminhamentoHumanoPublicado(
  fluxo:FlowRuntimeSnapshot,
  textoRecebido:string,
  disponivel:boolean
):{texto:string;bloco:string}|null{
  if(!fluxo.disponivel)return null;
  const normal=(v:string)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim();
  const mensagem=normal(textoRecebido);
  // Perguntas sobre horário/disponibilidade não são pedidos de transferência.
  if(/\b(horario|horarios|que horas|funcionamento|aberto|abertos|abrem|fecham|atendem)\b/.test(mensagem))return null;
  if(!/\b(falar|conversar|chamar|quero|preciso|atendimento)\b/.test(mensagem)||
     !/\b(atendente|consultor|pessoa|humano|humanizado)\b/.test(mensagem))return null;
  const mapa=new Map(fluxo.nodes.map(n=>[n.id,n]));
  const inicio=fluxo.edges.find(e=>normal(e.label||e.sourceHandle||"")==="falar com atendente");
  if(!inicio)return null;
  const condicao=mapa.get(inicio.to);
  if(!condicao||condicao.type!=="condition")return null;
  const escolha=disponivel?"dentro do horario":"fora do horario";
  const saida=fluxo.edges.find(e=>e.from===condicao.id&&normal(e.label||e.sourceHandle||"")===escolha);
  if(!saida)return null;
  const mensagemNode=mapa.get(saida.to);
  if(!mensagemNode||mensagemNode.type!=="ai"||!String(mensagemNode.text||"").trim())return null;
  const operacional=fluxo.edges.find(e=>e.from===mensagemNode.id);
  const blocoOperacional=operacional?mapa.get(operacional.to):null;
  if(!blocoOperacional||blocoOperacional.type!=="human")return null;
  const final=fluxo.edges.find(e=>e.from===blocoOperacional.id);
  if(!final||mapa.get(final.to)?.type!=="finish")return null;
  return {texto:String(mensagemNode.text),bloco:mensagemNode.id};
}
