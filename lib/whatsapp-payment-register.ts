// Pagamentos são lançados exclusivamente por funcionários autenticados em Vendas.
// Mantida apenas a interface legada para evitar reativação acidental por chamadas antigas.
export async function registrarPagamentoWhatsappAutomatico(_args:{
  processoId:string;
  conversaId?:string|null;
  mensagemId?:string|null;
  valor:number|null;
  confianca:number;
  nomeArquivo?:string|null;
  mimeType?:string|null;
  arquivoPath:string;
  legenda?:string|null;
  origem?:string|null;
}){
  return {ok:false,registrado:false,motivo:"Confirmação de pagamentos é exclusivamente manual no módulo Vendas."};
}
