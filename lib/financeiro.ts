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
  percentualEntradaAcordado?: number | null;
}) {
  const { formaPagamento, valorTotal, valorPago, reposicao, percentualEntradaAcordado } = args;

  if (valorTotal <= 0) return false;

  if (reposicao) {
    return valorPago + 0.005 >= valorTotal;
  }

  if (formaPagamento === "CARTAO") {
    return valorPago + 0.005 >= valorTotal;
  }

  if (formaPagamento === "PIX") {
    const percentual=percentualEntradaAcordado??60;
    if(!Number.isFinite(percentual)||percentual<=0||percentual>100)return false;
    return valorPago + 0.005 >= valorTotal * percentual / 100;
  }

  return false;
}

export function podeEntregar(valorTotal: number, valorPago: number) {
  return valorTotal > 0 && valorPago + 0.005 >= valorTotal;
}
