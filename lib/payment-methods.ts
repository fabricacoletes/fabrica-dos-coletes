export const FORMAS_PAGAMENTO=[
 {value:"PIX",label:"Pix"},
 {value:"DINHEIRO",label:"Dinheiro"},
 {value:"CARTAO",label:"Cartão de crédito"},
 {value:"CARTAO_DEBITO",label:"Cartão de débito"},
] as const;
export function formaPagamentoValida(forma:string){return FORMAS_PAGAMENTO.some(f=>f.value===forma);}
export function cartao(forma:string){return forma==="CARTAO"||forma==="CARTAO_DEBITO";}
export function nomeFormaPagamento(forma:string){return FORMAS_PAGAMENTO.find(f=>f.value===forma)?.label||forma;}
