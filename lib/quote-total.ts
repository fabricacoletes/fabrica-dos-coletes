function cents(value:unknown){
 const n=Number(value??0),c=Math.round(n*100);
 if(!Number.isFinite(n)||n<0||!Number.isSafeInteger(c)||n!==c/100)throw Error("Valor do orçamento inválido.");
 return c;
}
// Legacy quotes stored the item sum before subtracting the general discount.
// Read compatibility never mutates a saved quote or any payment ledger.
export function quoteTotal(stored:unknown,itemSum:unknown,generalDiscount:unknown){
 const saved=cents(stored),sum=cents(itemSum),discount=cents(generalDiscount);
 if(discount>sum)throw Error("Desconto geral não pode superar o total dos itens.");
 const net=sum-discount,legacy=discount>0&&saved===sum;
 if(saved!==net&&!legacy)throw Error("Total do orçamento diverge dos itens. Abra a edição e salve os dados antes de continuar.");
 return {liquido:net/100,legado:legacy,somaItens:sum/100,descontoGeral:discount/100};
}
