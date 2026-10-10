import { podeEntrarProducao, podeEntregar } from "@/lib/financeiro";

const ORDEM: Record<string, number> = {
  LAYOUT_APROVACAO: 0,
  PRENSA: 1,
  COSTURA: 2,
  MATERIAL_EM_LOJA: 3,
  ENTREGUE: 4,
};

export function entrouEmProducao(statusAtual: string | null, novoStatus: string) {
  const atual = ORDEM[statusAtual ?? ""] ?? 0;
  const novo = ORDEM[novoStatus] ?? 0;
  return atual < ORDEM.PRENSA && novo >= ORDEM.PRENSA;
}

export function validarAvancoStatus(args: {
  statusAtual: string | null;
  novoStatus: string;
  formaPagamento: "PIX" | "CARTAO" | null;
  valorTotal: number;
  valorPago: number;
  reposicao: boolean;
  valorEntradaAcordado?: number | null;
}) {
  const {
    statusAtual,
    novoStatus,
    formaPagamento,
    valorTotal,
    valorPago,
    reposicao,
    valorEntradaAcordado,
  } = args;

  if(statusAtual==="CANCELADA"&&novoStatus!=="CANCELADA"&&novoStatus!=="LAYOUT_APROVACAO"){
    throw new Error("Pedido cancelado não pode avançar. Reative manualmente em Layout Aprovação antes de continuar.");
  }

  if (novoStatus === "ENTREGUE" && !podeEntregar(valorTotal, valorPago)) {
    throw new Error("O pedido precisa estar totalmente quitado antes da entrega.");
  }

  if (entrouEmProducao(statusAtual, novoStatus)) {
    const liberado = podeEntrarProducao({
      formaPagamento,
      valorTotal,
      valorPago,
      reposicao,
      valorEntradaAcordado,
    });


    if (!liberado) {
      if (reposicao) {
        throw new Error("Reposição exige pagamento integral antes de entrar em produção.");
      }

      if (formaPagamento === "PIX" && valorPago > 0) {
        throw new Error("Entrada acordada ainda não atingida. Registre ou revise o acordo de pagamento antes de avançar.");
      }

      throw new Error("Pagamento insuficiente para liberar a produção.");
    }
  }

}

