/** Lista exata do piloto. Preserva o contato legado e mantém lista vazia bloqueada. */
export function contatoAutorizadoTesteIA(waId:string,env:Record<string,string|undefined>=process.env){
 const canon=(v:string)=>{const n=v.replace(/\D/g,"");return n.startsWith("55")&&n.length===13&&n[4]==="9"?n.slice(0,4)+n.slice(5):n;};
 const itens=[env.WHATSAPP_IA_TEST_WA_ID||"",...(env.WHATSAPP_IA_TEST_WA_IDS||"").split(/[,;\s]+/)];
 const autorizados=itens.filter(v=>/^\+?\d{10,15}$/.test(v.trim())).map(v=>canon(v.trim()));
 const remetente=canon(String(waId||""));
 return remetente.length>=10&&autorizados.includes(remetente);
}
