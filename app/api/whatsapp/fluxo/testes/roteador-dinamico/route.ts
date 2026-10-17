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
  const testesContinuacao=["1","2","3","Ver outra categoria","Quero um orçamento","Tenho uma dúvida"].map(mensagem=>{
    const plano=planejarAtendimentoPublicado(mensagem,fluxo,{
      bloco_atual:"pos-catalogo",aguardando_cliente:true
    });
    return {mensagem,seguro:plano.seguro,blocoDestino:plano.inicio,
      comandos:prepararComandosFluxo(plano).map(c=>c.tipo),motivo:plano.motivo};
  });
  const destinosEsperados=["tag-gerar-orcamento","escolher-categoria-produtos","explicar-face-unica-dupla-face","escolher-categoria-produtos","tag-gerar-orcamento","explicar-face-unica-dupla-face"];
  const verificacoes=testesContinuacao.map((t,i)=>({mensagem:t.mensagem,esperado:destinosEsperados[i],destino:t.blocoDestino,aprovado:t.seguro&&t.blocoDestino===destinosEsperados[i]}));
  const rejeicoes=[
    {mensagem:"4",estado:{bloco_atual:"pos-catalogo",aguardando_cliente:true}},
    {mensagem:"9",estado:{bloco_atual:"pos-catalogo",aguardando_cliente:true}},
    {mensagem:"1",estado:{bloco_atual:"bloco-inexistente",aguardando_cliente:true}},
    {mensagem:"sim",estado:{bloco_atual:"pos-catalogo",aguardando_cliente:true}}
  ].map(c=>{
    const plano=planejarAtendimentoPublicado(c.mensagem,fluxo,c.estado);
    return {mensagem:c.mensagem,estado:c.estado.bloco_atual,bloqueado:!plano.seguro,motivo:plano.motivo};
  });
  const homologacao={aprovados:verificacoes.filter(v=>v.aprovado).length,total:verificacoes.length,
    rejeicoesSeguras:rejeicoes.filter(v=>v.bloqueado).length,totalRejeicoes:rejeicoes.length};
  const verificacaoTextos=resultados.map(item=>{
    const plano=planejarAtendimentoPublicado(item.mensagem,fluxo);
    const comandos=prepararComandosFluxo(plano);
    const textosValidos=comandos.filter(c=>c.tipo==="TEXTO_APROVADO").every(c=>{
      const no=fluxo.nodes.find(n=>n.id===c.blocoId);
      return Boolean(no&&no.type==="ai"&&String(no.text||"").trim()===c.texto);
    });
    const nenhumEfeitoReal=comandos.every(c=>["TEXTO_APROVADO","CATALOGO","AGUARDAR_CLIENTE","BLOQUEADO"].includes(c.tipo));
    return {mensagem:item.mensagem,aprovado:textosValidos&&nenhumEfeitoReal,
      motivo:textosValidos?"Textos correspondem ao fluxo publicado.":"Texto divergente do fluxo publicado."};
  });
  const verificacaoCatalogos=["camisas","coletes","shorts","abadás"].map(categoria=>{
    const plano=planejarAtendimentoPublicado("Quero ver "+categoria,fluxo);
    const comandos=prepararComandosFluxo(plano);
    return {categoria,aprovado:plano.seguro&&comandos.some(c=>c.tipo==="CATALOGO")&&
      comandos.some(c=>c.tipo==="TEXTO_APROVADO"&&c.blocoId==="pos-catalogo"),
      comandos:comandos.map(c=>c.tipo)};
  });
  const aprovado=homologacao.aprovados===homologacao.total&&homologacao.rejeicoesSeguras===homologacao.totalRejeicoes&&
    verificacaoTextos.every(v=>v.aprovado)&&verificacaoCatalogos.every(v=>v.aprovado);
  return Response.json({ok:true,somenteLeitura:true,enviosRealizados:0,testesContinuacao,verificacoes,rejeicoes,homologacao,verificacaoTextos,verificacaoCatalogos,aprovado,
    versaoPublicadoEm:fluxo.publicado_em,problemasFluxo:fluxo.problemas,
    resultados},{headers:{"Cache-Control":"no-store"}});
}
