import { getSession } from "@/lib/auth";
import { obterFluxoPublicadoParaIA } from "@/lib/whatsapp-flow-runtime";
import { planejarAtendimentoPublicado } from "@/lib/whatsapp-flow-execution-plan";
import { resolverAtendentePublicado } from "@/lib/whatsapp-human-published-path";
import { resolverCaminhoReposicaoPublicado } from "@/lib/whatsapp-reposicao-published-path";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Homologação somente leitura; não envia mensagens nem altera estado da conversa.
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const fluxo=await obterFluxoPublicadoParaIA();
 const exemplos=[
  {nome:"saudação",texto:"Olá"},
  {nome:"catálogo",texto:"Quero ver os modelos"},
  {nome:"orçamento",texto:"Preciso de um orçamento"},
  {nome:"reposição",texto:"Quero fazer reposição"},
  {nome:"atendimento humano",texto:"Quero falar com atendente"},
  {nome:"pergunta incerta",texto:"xyz123 sem intenção"}
 ];
 const cenarios=exemplos.map(c=>{
  const plano=planejarAtendimentoPublicado(c.texto,fluxo);
  return {cenario:c.nome,intencao:plano.intencao,seguro:plano.seguro,
   inicio:plano.inicio,passos:plano.passos.map(p=>({bloco:p.id,acao:p.acao})),motivo:plano.motivo};
 });
 const variaveisPendentes=fluxo.nodes.filter(n=>n.type==="ai").map(n=>{
   const variaveis=Array.from(new Set(String(n.text||"").match(/\\{[a-z_][a-z0-9_]*\\}/gi)||[]));
   return {bloco:String(n.id),titulo:String(n.title||""),variaveis};
 }).filter(n=>n.variaveis.some(v=>!["{primeiro_nome}","{nome_cliente}"].includes(v.toLowerCase())));
 const humanoDentro=resolverAtendentePublicado(fluxo,"Quero falar com atendente",true);
 const humanoFora=resolverAtendentePublicado(fluxo,"Quero falar com atendente",false);
 const cobertura={
  humano:{executorEspecializadoPresente:true,
    dentroHorario:humanoDentro?{bloco:humanoDentro.bloco,operacao:humanoDentro.operacao}:null,
    foraHorario:humanoFora?{bloco:humanoFora.bloco,operacao:humanoFora.operacao}:null,
    validadoNoFluxo:Boolean(humanoDentro&&humanoFora),
    observa:"O executor de transferência humana existe no webhook, mas o planejador genérico ainda o classifica como pendente."},
  reposicao:{executorComercialExistente:true,executorDoBlocoLocalizarPedido:false,
    transicaoComVenda:resolverCaminhoReposicaoPublicado(fluxo,true),
    transicaoSemVenda:resolverCaminhoReposicaoPublicado(fluxo,false),
    observa:"A rotina comercial de reposição exige uma venda anterior; falta executar a busca e suas transições como blocos publicados."}
 };
 const saidasReposicao=fluxo.edges.filter(e=>e.from==="localizar-pedido-reposicao").map(e=>({
   id:e.id,rotulo:e.label,porta:e.sourceHandle,destino:e.to,
   tipoDestino:fluxo.nodes.find(n=>n.id===e.to)?.type??null,
   tituloDestino:fluxo.nodes.find(n=>n.id===e.to)?.title??null
 }));
 const contagem={blocos:fluxo.nodes.length,conexoes:fluxo.edges.length,problemas:fluxo.problemas.length};
 return Response.json({ok:fluxo.disponivel&&fluxo.problemas.length===0,publicado:fluxo.disponivel,
  nome:fluxo.nome,publicado_em:fluxo.publicado_em,contagem,problemas:fluxo.problemas,
  cenarios,saidasReposicao,cobertura,variaveisPendentes,quantidadeBlocosComVariaveisPendentes:variaveisPendentes.length,somenteLeitura:true,mensagensEnviadas:0,execucao:{planejador:"SIMULACAO",executorPublicado:"RESTRITO_A_TESTE_EXPERIMENTAL",execucaoCompletaValidada:false,pendencias:["Executar catálogos e demais tipos de blocos com confirmação de entrega","Validar estados e conexões em conversas reais autorizadas","Impedir resposta de fallback fora do fluxo publicado","Homologar retomada, etiquetas, orçamento, atendimento humano e follow-ups"]},nota:"Auditoria estrutural e planejamento em modo sombra; não comprova integração real nem publicação segura."},
  {headers:{"Cache-Control":"no-store"}});
}
