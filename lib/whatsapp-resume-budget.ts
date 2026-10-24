import {planejarRespostaEstrita} from "@/lib/whatsapp-published-response-plan";
const norm=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
/** Somente entrada comercial sem operação anterior. O caminho é escolhido do publicado. */
export function candidatoRetomadaColeta(fluxo:any,estado:any,mensagens:any[],memoria:any){
 if(!fluxo.disponivel||fluxo.problemas?.length||estado?.bloco_atual||memoria?.processo_id)return null;
 const dados=memoria?.dados_coletados||{};
 if(Object.keys(dados).some(k=>!k.startsWith("__")&&dados[k]))return null;
 if(!mensagens.length||mensagens.length>60||mensagens.some(m=>m.direcao!=="ENTRADA"||m.tipo!=="TEXT"||!String(m.texto||"").trim()))return null;
 const fontes=mensagens.map(m=>String(m.texto));const texto=norm(fontes.join("\n"));
 const produto=/\b(camisas?|coletes?|shorts?|abadas?)\b/.test(texto);
 const intencao=/\b(quero|querer|orcamento|cotacao|comprar|preciso|vou querer|fazer)\b/.test(texto);
 const quantidade=/\b(?:[1-9]\d?|100)\s*(?:unidades?|pecas?|camisas?|coletes?|shorts?|abadas?)\b/.test(texto)||/\b(?:uma|duas|dois|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/.test(texto);
 const tamanhos=/\b(?:tamanho\s*)?(?:p|m|g|gg|xg|xgg)\b/.test(texto);
 // Aceita pedidos descritos em mensagens fragmentadas, sem exigir a palavra "orçamento".
 if(!produto||!(intencao||(quantidade&&tamanhos)))return null;
 if(/\b(reposicao|repor|pedido|aprovado|pagamento|pix|comprovante|atendente|vendedor|cancelar|desistir)\b/.test(texto))return null;
 const starts=fluxo.nodes.filter((n:any)=>n.type==="start");
 if(starts.length!==1)return null;
 const links=fluxo.edges.filter((e:any)=>e.from===starts[0].id);
 if(links.length!==1)return null;
 const entrada=fluxo.nodes.find((n:any)=>n.id===links[0].to&&n.type==="customer");
 if(!entrada)return null;
 const estadoEntrada={bloco_atual:entrada.id,aguardando_cliente:true};
 const pontos=[entrada,...fluxo.nodes.filter((n:any)=>n.id==="boas-vindas"&&n.type==="ai"
  &&fluxo.edges.some((e:any)=>e.from===entrada.id&&e.to===n.id))];
 for(const ponto of pontos){
  const estadoPonto={bloco_atual:ponto.id,aguardando_cliente:true};
  const candidatos=fluxo.edges.filter((e:any)=>e.from===ponto.id&&/\b(orcamento|cotacao)\b/.test(norm(e.label||e.sourceHandle)))
   .filter((e:any)=>planejarRespostaEstrita(fluxo,estadoPonto,String(e.label||e.sourceHandle),false).motivo==="Coleta de orçamento necessária.");
  if(candidatos.length&&new Set(candidatos.map((e:any)=>e.to)).size===1)
   return {estado:estadoPonto,pendente:true,base:mensagens.at(-1),
    textoInicial:String(candidatos[0].label||candidatos[0].sourceHandle),fontes};
 }
 return null;
}
