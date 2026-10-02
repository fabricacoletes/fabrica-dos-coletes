"use client";
import AppShell from "@/components/ui/AppShell";

export default function FinanceiroPage(){
  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Financeiro</h1><p className="muted">Contas a receber, contas a pagar e fluxo de caixa.</p></div>
    </div>

    <div className="cards">
      <a className="card" href="/financeiro/receber">
        <h3>Contas a receber</h3>
        <strong>Vendas + lançamentos manuais</strong>
        <p className="muted">Acompanhe valores pendentes, parciais e pagos.</p>
      </a>

      <a className="card" href="/financeiro/pagar">
        <h3>Contas a pagar</h3>
        <strong>Despesas e fornecedores</strong>
        <p className="muted">Controle vencimentos e pagamentos.</p>
      </a>

      <a className="card" href="/financeiro/cartao">
        <h3>Recebimentos de cartão</h3>
        <strong>Repasses da operadora</strong>
        <p className="muted">O caixa só recebe quando o valor for efetivamente repassado.</p>
      </a>

      <a className="card" href="/financeiro/fluxo-caixa">
        <h3>Fluxo de caixa</h3>
        <strong>Entradas e saídas</strong>
        <p className="muted">Visão consolidada do movimento financeiro.</p>
      </a>
    </div>
  </main></AppShell>
}
