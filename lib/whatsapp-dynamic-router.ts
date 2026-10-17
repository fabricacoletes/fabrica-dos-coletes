import { classificarIntencao } from "@/lib/whatsapp-flow-decision-dryrun";
import type { FlowRuntimeSnapshot } from "@/lib/whatsapp-flow-runtime";

export type RoteamentoPublicado={
  intencao:string;
  confianca:"ALTA"|"BAIXA";
  blocoId:string|null;
  blocoTitulo:string|null;
  textoAprovado:string|null;
  executarAcao:"CATALOGO"|"ORCAMENTO"|"REPOSICAO"|"HUMANO"|"NENHUMA";
  diagnostico:string;
};

// Resposta textual só é autorizada quando existe um nó publicado com o texto.
// Nunca utiliza resposta redigida pelo modelo como mensagem ao cliente.
export function rotearMensagemNoFluxo(texto:string,fluxo:FlowRuntimeSnapshot,etapa=""):RoteamentoPublicado{
  const decisao=classificarIntencao(texto,etapa);
  const normalized=String(texto||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const catalogo=decisao.intencao==="CATALOGO";
  const tipoCatalogo=/\bcamisas?\b/.test(normalized)?"camisas":
    /\bcoletes?\b/.test(normalized)?"coletes":
    /\bshorts?\b|\bcalcoes?\b/.test(normalized)?"shorts":
    /\babadas?\b/.test(normalized)?"abadas":null;
  const ids:Record<string,string>={
    SAUDACAO:"boas-vindas",
    CATALOGO:tipoCatalogo?"catalogo-"+tipoCatalogo:"escolher-categoria-produtos",
    ORCAMENTO:"solicitar-dados-orcamento-pos-catalogo",
    REPOSICAO:"pedir-identificacao-reposicao",
    HUMANO:"verificar-horario-atendimento-humano"
  };
  const id=ids[decisao.intencao];
  const node=id?fluxo.nodes.find((n:any)=>n.id===id):null;
  const textoAprovado=node?.type==="ai"&&String(node.text||"").trim()
    ?String(node.text).trim():null;
  const acao=decisao.intencao==="CATALOGO"&&tipoCatalogo?"CATALOGO":
    decisao.intencao==="ORCAMENTO"?"ORCAMENTO":
    decisao.intencao==="REPOSICAO"?"REPOSICAO":
    decisao.intencao==="HUMANO"?"HUMANO":"NENHUMA";
  return {intencao:decisao.intencao,confianca:decisao.confianca,
    blocoId:node?.id??null,blocoTitulo:node?.title??null,
    textoAprovado,executarAcao:acao,
    diagnostico:!fluxo.disponivel?"Fluxo não publicado.":
      !node?"Sem destino seguro: revisão humana.":
      textoAprovado?"Texto encontrado no nó publicado.":
      node.type==="catalog"?"Ação de catálogo: executor necessário.":
      "Etapa sem resposta textual: executor ou decisão necessária."
  };
}
