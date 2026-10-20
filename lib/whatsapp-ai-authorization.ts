// Filtro determinístico de autorização para operações comerciais.
// É independente da intenção que o modelo classificar.
export type MensagemContexto={role:string;content:string};
function texto(v:unknown){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();}
function mensagemDeConfirmacao(v:string){
 const t=texto(v);
 // Pedidos de dados ("pode me informar os dados do orçamento?") nao
 // equivalem a pedir autorizacao para gerar um documento comercial.
 if(/\\b(pode me (informar|passar|enviar|dizer)|preciso (de|dos) dados|qual (o|a|sua)|me informe|me diga)\\b/.test(t))return false;
 return /\\b(posso|podemos|confirma|autoriza|aprova|confirmar|pode gerar|pode seguir)\\b/.test(t)
   && /\\b(orcamento|gerar|finalizar|seguir|aprovar|confirmar|dados (estao|ficaram) corretos|itens (estao|ficaram) corretos)\\b/.test(t);
}
function clienteAutorizou(v:string){
 const t=texto(v);
 return /\b(sim|pode gerar|pode fazer|pode seguir|confirmo|confirmado|autorizo|aprovado|esta correto|tudo certo)\b/.test(t)
   && !/\b(nao|não|ainda nao|espera|aguarda|mudar|alterar|errado)\b/.test(t);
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
