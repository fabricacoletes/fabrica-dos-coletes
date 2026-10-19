import { getSession } from "@/lib/auth";
import { obterFluxoPublicadoParaIA } from "@/lib/whatsapp-flow-runtime";
export const runtime="nodejs";
export const dynamic="force-dynamic";

/** Auditoria estática do fluxo efetivamente publicado; não envia ou grava mensagens. */
export async function GET(){
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
  const fluxo=await obterFluxoPublicadoParaIA();
  if(!fluxo.disponivel)return Response.json({ok:false,erro:"Sem fluxo publicado"},{status:422});
  const nos=new Map(fluxo.nodes.map(n=>[n.id,n]));
  const sair=(id:string,opcao?:string)=>fluxo.edges.find(e=>e.from===id&&(!opcao||e.sourceHandle===opcao||e.label===opcao));
  const checar=(opcao:string)=>{
    const origem=sair("verificar-horario-atendimento-humano",opcao);
    const mensagem=origem?nos.get(origem.to):null;
    const etiqueta=mensagem?sair(mensagem.id):null;
    const humano=etiqueta?nos.get(etiqueta.to):null;
    const fim=humano?sair(humano.id):null;
    const destino=fim?nos.get(fim.to):null;
    return {opcao,aprovado:Boolean(mensagem?.type==="ai"&&mensagem?.text&&humano?.type==="human"&&destino?.type==="finish"),
      texto:mensagem?.text||null,bloco:mensagem?.id||null,
      operacao:humano?.title||null,final:destino?.title||null};
  };
  const entrada=sair("boas-vindas","Falar com atendente");
  const direta=fluxo.edges.filter(e=>e.to==="verificar-horario-atendimento-humano"&&e.from==="primeira-mensagem").map(e=>e.label||e.sourceHandle);
  const caminhos=[checar("Dentro do horário"),checar("Fora do horário")];
  return Response.json({ok:Boolean(entrada&&caminhos.every(x=>x.aprovado)),publicado_em:fluxo.publicado_em,
    entrada:entrada?{origem:entrada.from,destino:entrada.to}:null,atalhos:direta,caminhos,
    problemas:fluxo.problemas,observacao:"Somente leitura; não comprova disparos, etiquetas persistidas nem status de conversas."});
}
