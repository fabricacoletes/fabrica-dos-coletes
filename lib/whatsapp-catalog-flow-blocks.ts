import { MENSAGENS_CATALOGO } from "@/lib/whatsapp-catalog-category-messages";

const CONFIG=[
  {categoria:"CAMISA",origem:"catalogo-camisas",id:"pos-catalogo-camisas",nome:"Camisas",y:100},
  {categoria:"COLETE",origem:"catalogo-coletes",id:"pos-catalogo-coletes",nome:"Coletes",y:280},
  {categoria:"SHORT",origem:"catalogo-shorts",id:"pos-catalogo-shorts",nome:"Shorts",y:460},
  {categoria:"ABADA",origem:"catalogo-abadas",id:"pos-catalogo-abadas",nome:"Abadás",y:640}
] as const;
const OPCOES=["Solicitar um orçamento","Conhecer outros produtos","Tirar uma dúvida"];
export const catalogoBlocos=CONFIG;

/** Migração apenas do rascunho apresentado no editor. Nunca altera o publicado automaticamente. */
export function adicionarBlocosEditaveisCatalogo(draft:any){
  if(!draft||!Array.isArray(draft.nodes)||!Array.isArray(draft.edges))return draft;
  const nodes=draft.nodes.map((n:any)=>({...n}));
  const edges=draft.edges.map((e:any)=>({...e}));
  const alvo=nodes.find((n:any)=>n.id==="cliente-pos-catalogo" || n.id==="pos-catalogo");
  if(!alvo)return draft;
  for(const cfg of CONFIG){
    const origem=nodes.find((n:any)=>n.id===cfg.origem);
    if(!origem)continue;
    if(nodes.some((n:any)=>n.id===cfg.id))continue;
    const antiga=edges.filter((e:any)=>e.from===cfg.origem&&e.to===alvo.id);
    if(antiga.length!==1)continue;
    const mensagem=MENSAGENS_CATALOGO[cfg.categoria]+"\n\n*Como deseja continuar?* 😊";
    nodes.push({id:cfg.id,type:"ai",title:"Após catálogo — "+cfg.nome,text:mensagem,
      choices:[...OPCOES],instruction:"Enviar somente após confirmar o envio de pelo menos uma mídia desta categoria.",x:Number(origem.x||1000)+350,y:Number(origem.y||cfg.y)});
    antiga[0].to=cfg.id;
    const mapeamentos=[
      ["Solicitar um orçamento","Quero um orçamento"],
      ["Conhecer outros produtos","Ver outra categoria"],
      ["Tirar uma dúvida","Tenho uma dúvida"]
    ];
    for(const [nova,anterior] of mapeamentos){
      const saida=edges.find((e:any)=>e.from===alvo.id&&(e.sourceHandle===anterior||e.label===anterior));
      const destino=saida?.to || (nova==="Solicitar um orçamento" ? nodes.find((n:any)=>n.id==="solicitar-dados-orcamento-pos-catalogo")?.id : nova==="Conhecer outros produtos" ? nodes.find((n:any)=>n.id==="escolher-categoria-produtos")?.id : nodes.find((n:any)=>n.id==="interpretar-resposta-pos-catalogo")?.id);
      if(destino)edges.push({id:"categoria-"+cfg.categoria+"-"+nova.replace(/\s+/g,"-"),from:cfg.id,to:destino,label:nova,sourceHandle:nova});
    }
  }
  return {...draft,nodes,edges};
}
