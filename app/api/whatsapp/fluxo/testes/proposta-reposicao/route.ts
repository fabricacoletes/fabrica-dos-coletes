import {getSession} from "@/lib/auth";
import {obterFluxoPublicadoParaIA} from "@/lib/whatsapp-flow-runtime";
import {resolverCaminhoReposicaoPublicado} from "@/lib/whatsapp-reposicao-published-path";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Proposta de migracao: leitura somente. Nunca altera o rascunho ou publicado.
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const fluxo=await obterFluxoPublicadoParaIA();
 const origem="localizar-pedido-reposicao";
 const saidas=fluxo.edges.filter(e=>e.from===origem).map(e=>({
  id:e.id,rotulo:e.label,porta:e.sourceHandle,destino:e.to,
  tituloDestino:fluxo.nodes.find(n=>n.id===e.to)?.title??null,
  tipoDestino:fluxo.nodes.find(n=>n.id===e.to)?.type??null
 }));
 const comVenda=resolverCaminhoReposicaoPublicado(fluxo,true);
 const semVenda=resolverCaminhoReposicaoPublicado(fluxo,false);
 return Response.json({
  ok:fluxo.disponivel,publicadoEm:fluxo.publicado_em,origem,saidas,
  verificacoes:{comVenda,semVenda},
  precisaRevisao:!comVenda.seguro||!semVenda.seguro,
  orientacao:"É necessário criar duas conexões explícitas com rótulos Encontrado e Não encontrado, apontando para os blocos corretos já revisados. Não aplicar a sugestão automaticamente.",
  cuidados:["Não substituir a conexão __default sem conferir seu destino","Não publicar alterações sem revisar o rascunho","Não enviar mensagem nem criar pedido durante a auditoria"],
  somenteLeitura:true,mensagensEnviadas:0,pedidosAlterados:0
 },{headers:{"Cache-Control":"no-store"}});
}
