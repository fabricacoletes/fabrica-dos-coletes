import {calcularDescontoOrcamento} from "@/lib/quote-discount";

/** Mantém o desconto geral aprovado e recalcula os itens em centavos. */
export function calcularTotalItensVenda(itens:any[],venda:any){
 if(!itens.length)throw Error("Adicione pelo menos um produto.");
 return calcularDescontoOrcamento(itens,venda?.desconto_tipo||"VALOR",venda?.desconto_valor??venda?.desconto_total??0);
}
