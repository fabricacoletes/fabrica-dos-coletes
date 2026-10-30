import {planejarRespostaEstrita} from "@/lib/whatsapp-published-response-plan";
import {somenteListaJogadores} from "@/lib/whatsapp-player-list-data";
import {apresentacaoNaBoasVindas} from "@/lib/whatsapp-customer-name";
const norm=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
/** Eventos de interface não são respostas; a edição substitui sua origem. */
export function mensagensRetomadaComEdicoes(mensagens:any[]){
 const contexto:any[]=[];
 for(const original of mensagens){
  const m={...original};
  if(m.tipo==='REACTION'||m.raw_json?.type==='reaction')continue;
  if(m.tipo!=='EDIT'){contexto.push(m);continue;}
  const raw=m.raw_json||{},edit=raw.edit||raw.edited_message||{};
  const texto=String(edit.text?.body??edit.body??raw.text?.body??raw.body??'').trim();
  const id=String(edit.message_id??edit.id??raw.context?.id??raw.message_id??'');
  const indice=id?contexto.findIndex(x=>x.direcao===m.direcao&&String(x.meta_message_id||'')===id):-1;
  if(indice>=0){
   if(texto)contexto[indice]={...contexto[indice],tipo:'TEXT',texto};
   else contexto.splice(indice,1); // Sem nova leitura, não reutilizar a versão anterior.
  }else if(texto)contexto.push({...m,tipo:'TEXT',texto});
 }
 return contexto;
}
export function nomeRespondidoAoAtendente(mensagens:any[]){
 let aguardando=false;let nome:string|null=null;
 for(const m of mensagens){
  if(m.direcao==='SAIDA'){
   const humano=m.enviado_por||m.raw_json?.origem==='WHATSAPP_BUSINESS_APP';
   const texto=norm(m.texto).replace(/[?!.,]/g,'').replace(/\s+/g,' ').trim();
   aguardando=Boolean(humano&&/^(?:qual (?:e )?(?:o )?seu nome|como (?:voce )?se chama|(?:me )?(?:informe|diga) (?:o )?seu nome)$/.test(texto));
  }else if(aguardando&&m.direcao==='ENTRADA'&&m.tipo==='TEXT'){
   if(/\b(preco|cotacao|valor|modelos?|catalogo|disponivel|beleza|legal|otimo|bem|tudo|obrigad[oa]|sim|nao)\b/.test(norm(m.texto)))continue;
   const resposta=apresentacaoNaBoasVindas(String(m.texto||''));
   if(resposta&&!resposta.intencao){nome=resposta.nome;aguardando=false;}
  }
 }
 return nome;
}
/** Somente entrada comercial sem operação anterior. O caminho é escolhido do publicado. */
export function candidatoRetomadaColeta(fluxo:any,estado:any,mensagens:any[],memoria:any){
 if(!fluxo.disponivel||fluxo.problemas?.length||estado?.bloco_atual||memoria?.processo_id)return null;
 const dados=memoria?.dados_coletados||{};
 if(Object.keys(dados).some(k=>!k.startsWith("__")&&dados[k]))return null;
 if(!mensagens.length||mensagens.length>100)return null;
 // Conversas atendidas no Business também podem iniciar uma coleta. As saídas
 // humanas contextualizam o atendimento, mas nunca viram dados ou consentimento.
 // Uma saída automática operacional exige a reconciliação da etapa original.
 if(mensagens.some(m=>m.direcao==="SAIDA"&&m.raw_json?.origem!=="WHATSAPP_BUSINESS_APP"&&!m.enviado_por))return null;
 if(mensagens.some(m=>m.direcao==="SAIDA"&&(m.tipo==='DOCUMENT'||/\b(pix|comprovante|pago|quitado|aprovado|pagamento)\b/.test(norm(m.texto)))))return null;
 const entradas=mensagens.filter(m=>m.direcao==="ENTRADA");
 if(!entradas.length||entradas.some(m=>!String(m.texto||"").trim()))return null;
 const fontes=entradas.map(m=>String(m.texto)).filter(t=>!somenteListaJogadores(t));
 const texto=norm(fontes.join("\n"));
 const produto=/\b(camisas?|coletes?|shorts?|abadas?)\b/.test(texto);
 const preco=/\b(preco|precos|valor|valores|quanto custa|quanto fica|quanto sai|ta quanto|fica quanto)\b/.test(norm(entradas.at(-1)?.texto));
 const intencao=preco||/\b(quero|querer|orcamento|cotacao|comprar|preciso|vou querer|fazer)\b/.test(texto);
 const quantidade=/\b(?:[1-9]\d?|100)\s*(?:unidades?|pecas?|camisas?|coletes?|shorts?|abadas?)\b/.test(texto)||/\b(?:uma|duas|dois|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/.test(texto);
 // Aceita pedidos descritos em mensagens fragmentadas, sem exigir a palavra "orçamento".
 // Produto e quantidade já justificam esclarecer uma cotação, inclusive com
 // erro de digitação no pedido. Tamanhos são opcionais, nunca uma condição de entrada.
 if(!(produto&&(intencao||quantidade))&&!preco&&!/\b(orcamento|cotacao)\b/.test(texto))return null;
 if(/\b(?:nao quero|nao preciso|nao gostaria de)\s+(?:um |o )?(?:orcamento|cotacao|comprar|precos?|valores?)\b/.test(texto))return null;
 if(/\b(reposicao|repor|aprovado|pagamento|pix|comprovante|atendente|vendedor|cancelar|desistir)\b/.test(texto)||/\b(?:meu|nosso|numero do)\s+pedido\b/.test(texto))return null;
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
   return {estado:estadoPonto,pendente:true,base:entradas.at(-1),
    textoInicial:String(candidatos[0].label||candidatos[0].sourceHandle),fontes,nomeConfirmado:nomeRespondidoAoAtendente(mensagens)};
 }
 return null;
}



