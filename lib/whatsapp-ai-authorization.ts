// Filtro determinístico de autorização para operações comerciais.
// É independente da intenção que o modelo classificar.
export type MensagemContexto={role:string;content:string};
function texto(v:unknown){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();}
function mensagemDeConfirmacao(v:string){
 const t=texto(v);
 // Confirmar produto ou quantidade nao equivale a autorizar geracao.
 return /\?/.test(t)
   && /\b(posso|podemos|pode|autoriza|autorizar|aprova|aprovar)\b/.test(t)
   && /\b(gerar|emitir|finalizar|criar|enviar)\b/.test(t)
   && /\b(orcamento|pdf)\b/.test(t);
}
function clienteAutorizou(v:string){
 const t=texto(v);
 return /\b(sim|pode gerar|pode fazer|pode seguir|confirmo|confirmado|autorizo|aprovado|esta correto|tudo certo)\b/.test(t)
   && !/\b(nao|ainda nao|espera|espere|aguarda|aguarde|mudar|mude|alterar|altere|trocar|troque|troca|corrigir|corrija|corrige|ajustar|ajuste|modificar|modifique|errado|incorreto|depois|mais tarde|mas|porem|exceto)\b/.test(t);
}
export function verificarAutorizacaoGeracao(historico:MensagemContexto[],mensagemAtual:string){
 const anteriores=[...historico];
 // A mensagem atual pode já constar no histórico.
 const ultimo=anteriores[anteriores.length-1];
 if(ultimo?.role==="user"&&texto(ultimo.content)===texto(mensagemAtual))anteriores.pop();
 const ultimaResposta=[...anteriores].reverse().find(m=>m.role==="assistant");
 const confirmacaoPerguntada=Boolean(ultimaResposta&&mensagemDeConfirmacao(ultimaResposta.content));
 const concordanciaExplicita=clienteAutorizou(mensagemAtual);
 return {permitido:confirmacaoPerguntada&&concordanciaExplicita,confirmacaoPerguntada,concordanciaExplicita};
}
