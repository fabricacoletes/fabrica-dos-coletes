import { podeEntrarProducao, podeEntregar } from "@/lib/financeiro";

export function validarAvancoStatus(args: {
  statusAtual: string | null;
  novoStatus: string;
  formaPagamento: "PIX" | "CARTAO" | null;
  valorTotal: number;
  valorPago: number;
  reposicao: boolean;
  liberacaoFinanceiraManual?: boolean;
}) {
  const {
    novoStatus,
    formaPagamento,
    valorTotal,
    valorPago,
    reposicao,
    liberacaoFinanceiraManual = false,
  } = args;

  if (novoStatus === "PRENSA") {
    const liberado = podeEntrarProducao({
      formaPagamento,
      valorTotal,
      valorPago,
      reposicao,
    });

    const excecaoPermitida =
      formaPagamento === "PIX" &&
      !reposicao &&
      liberacaoFinanceiraManual &&
      valorPago > 0;

    if (!liberado && !excecaoPermitida) {
      if (reposicao) {
        throw new Error("Reposição exige pagamento integral antes de entrar em produção.");
      }

      if (formaPagamento === "PIX" && valorPago > 0) {
        throw new Error("PIX abaixo de 60%. É necessária liberação financeira manual para avançar.");
      }

      throw new Error("Pagamento insuficiente para liberar a produção.");
    }
  }

  if (novoStatus === "ENTREGUE" && !podeEntregar(valorTotal, valorPago)) {
    throw new Error("O pedido precisa estar totalmente quitado antes da entrega.");
  }
}
