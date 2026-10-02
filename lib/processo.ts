import { podeEntrarProducao, podeEntregar } from "@/lib/financeiro";

export function validarAvancoStatus(args: {
  statusAtual: string | null;
  novoStatus: string;
  formaPagamento: "PIX" | "CARTAO" | null;
  valorTotal: number;
  valorPago: number;
  reposicao: boolean;
}) {
  const { novoStatus, formaPagamento, valorTotal, valorPago, reposicao } = args;

  if (novoStatus === "PRENSA") {
    const liberado = podeEntrarProducao({
      formaPagamento,
      valorTotal,
      valorPago,
      reposicao,
    });

    if (!liberado) {
      throw new Error("Pagamento insuficiente para liberar a produção.");
    }
  }

  if (novoStatus === "ENTREGUE" && !podeEntregar(valorTotal, valorPago)) {
    throw new Error("O pedido precisa estar totalmente quitado antes da entrega.");
  }
}
