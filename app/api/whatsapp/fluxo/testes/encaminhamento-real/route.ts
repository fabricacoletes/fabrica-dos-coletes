import { getSession } from "@/lib/auth";
import { obterFluxoPublicadoParaIA } from "@/lib/whatsapp-flow-runtime";
import { resolverAtendentePublicado } from "@/lib/whatsapp-human-published-path";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(){
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
  const fluxo=await obterFluxoPublicadoParaIA();
  const casos=[
    ["Falar com atendente",true,true],
    ["quero falar com atendente",true,true],
    ["Quero falar com uma pessoa",true,true],
    ["Chama um vendedor",true,true],
    ["Quero falar com a Tainá",false,true],
    ["Qual horário de atendimento humano?",true,false],
    ["Preciso saber o horário",false,false],
    ["Quero orçamento",true,false]
  ] as const;
  const resultados=casos.map(([mensagem,dentro,esperado])=>{
    const caminho=resolverAtendentePublicado(fluxo,mensagem,dentro);
    return {mensagem,dentro_do_horario:dentro,aprovado:Boolean(caminho)===esperado,
      bloco:caminho?.bloco??null,etiqueta:caminho?.operacao??null,estado:caminho?.destino??null};
  });
  return Response.json({ok:fluxo.disponivel&&resultados.every(x=>x.aprovado),
    publicado_em:fluxo.publicado_em,resultados,
    nota:"Somente leitura. Não envia mensagens nem altera conversas."});
}
