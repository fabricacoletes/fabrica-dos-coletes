import { getSession } from "@/lib/auth";
import { obterFluxoPublicadoParaIA, resolverEncaminhamentoHumanoPublicado } from "@/lib/whatsapp-flow-runtime";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Testes apenas de leitura: não envia WhatsApp, não altera clientes nem conversas.
export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
  const fluxo=await obterFluxoPublicadoParaIA();
  if(!fluxo.disponivel)return Response.json({ok:false,erro:"Fluxo não publicado",problemas:fluxo.problemas},{status:422});
  const dentro=resolverEncaminhamentoHumanoPublicado(fluxo,"falar com atendente",true);
  const fora=resolverEncaminhamentoHumanoPublicado(fluxo,"falar com atendente",false);
  const testes=[
    {nome:"pedido dentro do horario",ok:Boolean(dentro?.texto),bloco:dentro?.bloco??null},
    {nome:"pedido fora do horario",ok:Boolean(fora?.texto),bloco:fora?.bloco??null},
    {nome:"sinonimo de transferencia",ok:Boolean(resolverEncaminhamentoHumanoPublicado(fluxo,"quero uma pessoa",true))},
    {nome:"horario nao transfere",ok:resolverEncaminhamentoHumanoPublicado(fluxo,"qual horario de atendimento humano?",true)===null},
    {nome:"horario sem acento nao transfere",ok:resolverEncaminhamentoHumanoPublicado(fluxo,"horario atendimento",false)===null},
    {nome:"pedido comum nao transfere",ok:resolverEncaminhamentoHumanoPublicado(fluxo,"quero orcamento",true)===null}
  ];
  const aprovado=testes.every(x=>x.ok);
  return Response.json({ok:aprovado,publicado_em:fluxo.publicado_em,testes,problemas:fluxo.problemas,
    mensagens:{dentro:dentro?.texto??null,fora:fora?.texto??null},
    nota:"Validação estática e sem envio. Não confirma etiquetas persistidas nem funcionamento do número real."},{status:aprovado?200:422});
}
