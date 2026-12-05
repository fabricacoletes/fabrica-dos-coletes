import {calcularDescontoOrcamento} from "@/lib/quote-discount";

/** Mantém o desconto geral aprovado e recalcula os itens em centavos. */
export function calcularTotalItensVenda(itens:any[],venda:any){
 if(!itens.length)throw Error("Adicione pelo menos um produto.");
 for(const item of itens){
  const descricao=String(item.descricao||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  if(/\b(CAMISA|CAMISETA|COLETE|SHORT|ABADA|MEIAO)S?\b/i.test(descricao)&&!Number.isInteger(Number(item.quantidade))){
   throw Error("Informe uma quantidade inteira para "+(item.descricao||"o produto")+". Confira a quantidade antes de salvar.");
  }
 }
 return calcularDescontoOrcamento(itens,venda?.desconto_tipo||"VALOR",venda?.desconto_valor??venda?.desconto_total??0);
}
