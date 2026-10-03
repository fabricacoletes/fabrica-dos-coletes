"use client";
import AppShell from "@/components/ui/AppShell";

export default function FinanceiroPage(){
  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Financeiro</h1><p className="muted">Contas a Receber, contas a pagar e fluxo de caixa.</p></div>
    </div>

    <div className="cards">
      <a className="card" href="/financeiro/receber">
        <h3>Contas a Receber</h3>
        <strong>Vendas + Lançamentos Manuais</strong>
        <p className="muted">Acompanhe valores pendentes, parciais e pagos.</p>
      </a>

      <a className="card" href="/financeiro/pagar">
        <h3>Contas a Pagar</h3>
        <strong>Despesas e Fornecedores</strong>
        <p className="muted">Controle vencimentos e pagamentos.</p>
      </a>

      <a className="card" href="/financeiro/cartao">
        <h3>Recebimentos de Cartão</h3>
        <strong>Repasses da Operadora</strong>
        <p className="muted">O caixa só recebe quando o valor for efetivamente repassado.</p>
      </a>

      <a className="card" href="/financeiro/fluxo-caixa">
        <h3>Fluxo de Caixa</h3>
        <strong>Entradas e Saídas</strong>
        <p className="muted">Visão consolidada do movimento financeiro.</p>
      </a>
    </div>
  </main></AppShell>
}
