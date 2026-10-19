export type FormaPagamento = "PIX" | "CARTAO";
export type StatusFinanceiro = "PENDENTE" | "PARCIAL" | "PAGO";

export function calcularStatusFinanceiro(valorTotal: number, valorPago: number): StatusFinanceiro {
  if (valorPago <= 0) return "PENDENTE";
  if (valorTotal <= 0) return "PARCIAL";
  if (valorPago + 0.005 >= valorTotal) return "PAGO";
  return "PARCIAL";
}

export function podeEntrarProducao(args: {
  formaPagamento: FormaPagamento | null;
  valorTotal: number;
  valorPago: number;
  reposicao: boolean;
  valorEntradaAcordado?: number | null;
}) {
  const { formaPagamento, valorTotal, valorPago, reposicao, valorEntradaAcordado } = args;

  if (valorTotal <= 0) return false;

  if (reposicao) {
    return valorPago + 0.005 >= valorTotal;
  }

  if (formaPagamento === "CARTAO") {
    return valorPago + 0.005 >= valorTotal;
  }

  if (formaPagamento === "PIX") {
    if(valorEntradaAcordado!=null && (!Number.isFinite(valorEntradaAcordado) || valorEntradaAcordado<=0 || valorEntradaAcordado>valorTotal))return false;
    const entradaMinima=Math.max(valorTotal*0.6,valorEntradaAcordado??0);
    return valorPago + 0.005 >= entradaMinima;
  }

  return false;
}

export function podeEntregar(valorTotal: number, valorPago: number) {
  return valorTotal > 0 && valorPago + 0.005 >= valorTotal;
}
