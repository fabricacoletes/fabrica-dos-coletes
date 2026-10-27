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

// A sale already in production must keep satisfying the payment gate after an edit.
export function validarEntradaAposEdicaoEmProducao(args: {
  statusAtual: string | null;
  formaPagamento: FormaPagamento | null;
  valorTotal: number;
  valorPago: number;
  reposicao: boolean;
  valorEntradaAcordado?: number | null;
}): void {
  if(!["PRENSA","COSTURA","MATERIAL_EM_LOJA"].includes(args.statusAtual??""))return;
  if(!podeEntrarProducao(args)){
    throw new Error("Pagamento insuficiente para manter o pedido em produção após alterar o valor total ou a entrada acordada.");
  }
}

export function podeEntregar(valorTotal: number, valorPago: number) {
  return valorTotal > 0 && valorPago + 0.005 >= valorTotal;
}

// Editing the total of an already delivered sale must not recreate a debt.
export function validarQuitacaoAposEdicaoDeTotal(
  statusAtual: string | null,
  novoValorTotal: number,
  valorRegistrado: number
): void {
  if (statusAtual === "ENTREGUE" && novoValorTotal > valorRegistrado + 0.005) {
    throw new Error("Venda entregue deve permanecer integralmente quitada. Registre o pagamento antes de aumentar o valor total.");
  }
}
