// Comprovantes recebidos no WhatsApp não são confirmação de crédito.
// Mantido como stub de compatibilidade; nunca grava pagamentos automaticamente.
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
  return {
    ok:false,
    registrado:false,
    requerConferenciaHumana:true,
    motivo:"Comprovante identificado não confirma recebimento. Conferir manualmente antes de registrar pagamento."
  };
}
