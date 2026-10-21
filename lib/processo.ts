import { podeEntrarProducao, podeEntregar } from "@/lib/financeiro";

const ORDEM: Record<string, number> = {
  LAYOUT_APROVACAO: 0,
  PRENSA: 1,
  COSTURA: 2,
  MATERIAL_EM_LOJA: 3,
  ENTREGUE: 4,
};

// Concluir ou reabrir muda a lista do pedido, sem reiniciar a produção.
export function transicaoConclusao(statusAtual: string | null, novoStatus: string) {
  return statusAtual !== novoStatus &&
    ((novoStatus === "ENTREGUE" && statusAtual != null && statusAtual in ORDEM) ||
     (statusAtual === "ENTREGUE" && novoStatus in ORDEM));
}

export function entrouEmProducao(statusAtual: string | null, novoStatus: string) {
  if (transicaoConclusao(statusAtual, novoStatus)) return false;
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
  liberacaoFinanceiraManual?: boolean;
  valorEntradaAcordado?: number | null;
}) {
  const {
    statusAtual,
    novoStatus,
    formaPagamento,
    valorTotal,
    valorPago,
    reposicao,
    liberacaoFinanceiraManual = false,
    valorEntradaAcordado,
  } = args;

  if (transicaoConclusao(statusAtual, novoStatus)) {
    if (novoStatus === "ENTREGUE" && !podeEntregar(valorTotal, valorPago)) {
      throw new Error("O pedido precisa estar totalmente quitado antes da entrega.");
    }
    return;
  }

  // Evita pular etapas ou regredir acidentalmente sem alterar dados existentes.
  const etapaAtual = ORDEM[statusAtual ?? ""];
  const etapaNova = ORDEM[novoStatus];
  if (statusAtual === "CANCELADA" && novoStatus !== "CANCELADA" && novoStatus !== "LAYOUT_APROVACAO") {
    throw new Error("Pedido cancelado precisa ser reativado em Layout Aprovação antes de avançar.");
  }
  if (etapaAtual !== undefined && etapaNova !== undefined && etapaNova > etapaAtual + 1) {
    throw new Error("Avance a produção uma etapa por vez.");
  }
  if (etapaAtual !== undefined && etapaNova !== undefined && etapaNova < etapaAtual) {
    throw new Error("Retorno de etapa exige procedimento de correção específico.");
  }

  if (entrouEmProducao(statusAtual, novoStatus)) {
    const liberado = podeEntrarProducao({
      formaPagamento,
      valorTotal,
      valorPago,
      reposicao,
      valorEntradaAcordado,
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
