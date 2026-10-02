const menu = [
  "Dashboard","WhatsApp / Atendimentos","Calendário","Orçamentos","Vendas",
  "Cadastros","Produtos","Estoque","Produção","Financeiro","Fiscal","Relatórios","Configurações"
];

export default function Home() {
  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand">Fábrica dos Coletes</div>
        <nav className="nav">
          {menu.map((item) => <a key={item} href="#">{item}</a>)}
        </nav>
      </aside>
      <section className="content">
        <h1>Dashboard</h1>
        <p className="muted">Visão geral operacional da Fábrica dos Coletes.</p>
        <div className="cards">
          <div className="card"><h3>Valor do Caixa</h3><strong>R$ 0,00</strong></div>
          <div className="card"><h3>A receber hoje</h3><strong>R$ 0,00</strong></div>
          <div className="card"><h3>A pagar hoje</h3><strong>R$ 0,00</strong></div>
          <div className="card"><h3>Recebido no mês</h3><strong>R$ 0,00</strong></div>
          <div className="card"><h3>Layout aprovação</h3><strong>0</strong></div>
          <div className="card"><h3>Prensa</h3><strong>0</strong></div>
          <div className="card"><h3>Costura</h3><strong>0</strong></div>
          <div className="card"><h3>Material em loja</h3><strong>0</strong></div>
        </div>
      </section>
    </main>
  );
}
