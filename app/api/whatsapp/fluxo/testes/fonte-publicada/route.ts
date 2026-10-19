import { getSession } from "@/lib/auth";
import { obterFluxoPublicadoParaIA } from "@/lib/whatsapp-flow-runtime";
export const runtime="nodejs";
export const dynamic="force-dynamic";

/** Somente leitura do fluxo publicado no banco da própria instância. */
export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const fluxo=await obterFluxoPublicadoParaIA();
  const blocos=fluxo.nodes.filter(n=>/atendent|human|horari/i.test([n.title,n.text,n.id].join(" ")))
    .map(n=>({id:n.id,titulo:n.title,tipo:n.type,texto:n.text}));
  const ids=new Set(blocos.map(n=>n.id));
  const conexoes=fluxo.edges.filter(e=>ids.has(e.from)||ids.has(e.to))
    .map(e=>({de:e.from,para:e.to,opcao:e.label||e.sourceHandle||null}));
  return Response.json({ok:fluxo.disponivel,publicado_em:fluxo.publicado_em,
    total_blocos:fluxo.nodes.length,total_conexoes:fluxo.edges.length,
    blocos,conexoes,problemas:fluxo.problemas,
    observacao:"Leitura somente. Nenhuma mensagem enviada, fluxo alterado ou automação ativada."});
}
