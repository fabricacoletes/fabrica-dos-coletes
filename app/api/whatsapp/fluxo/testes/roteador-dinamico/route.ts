import {getSession} from "@/lib/auth";
import {obterFluxoPublicadoParaIA} from "@/lib/whatsapp-flow-runtime";
import {rotearMensagemNoFluxo} from "@/lib/whatsapp-dynamic-router";
import {planejarAtendimentoPublicado} from "@/lib/whatsapp-flow-execution-plan";
import {prepararComandosFluxo} from "@/lib/whatsapp-flow-command-builder";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const frases=[
  "Oi","Quero ver camisas","Me mostra os coletes","Quero o catálogo de shorts",
  "Quero fazer um orçamento","Preciso de reposição","Quero falar com atendente",
  "Quero mais duas peças do pedido anterior","Qual o valor das camisas?",
  "Qual o pix?","Já paguei","Tenho uma dúvida"
];
export async function GET(){
  if(!await getSession())return Response.json({erro:"Não autorizado"},{status:401});
  const fluxo=await obterFluxoPublicadoParaIA();
  const resultados=frases.map(mensagem=>{
    const rota=rotearMensagemNoFluxo(mensagem,fluxo);
    const plano=planejarAtendimentoPublicado(mensagem,fluxo);
    const comandos=prepararComandosFluxo(plano);
    return {mensagem,intencao:rota.intencao,confianca:rota.confianca,
      bloco:rota.blocoTitulo,acao:rota.executarAcao,
      mensagemAprovada:Boolean(rota.textoAprovado),diagnostico:rota.diagnostico,
      planoSeguro:plano.seguro,passos:plano.passos.map(p=>({id:p.id,acao:p.acao})),
      comandos:comandos.map(c=>({tipo:c.tipo,blocoId:c.blocoId,...(c.tipo==="CATALOGO"?{categoria:c.categoria}:{} )})),
      proximoEstado:plano.proximoEstado,motivoPlano:plano.motivo};
  });
  return Response.json({ok:true,somenteLeitura:true,enviosRealizados:0,
    versaoPublicadoEm:fluxo.publicado_em,problemasFluxo:fluxo.problemas,
    resultados},{headers:{"Cache-Control":"no-store"}});
}
