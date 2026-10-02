import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

const menu = [
  { label: "Dashboard", href: "/" },
  { label: "WhatsApp / Atendimentos", href: "#" },
  { label: "Calendário", href: "/calendario" },
  { label: "Orçamentos", href: "/orcamentos" },
  { label: "Vendas", href: "/vendas" },
  { label: "Clientes", href: "/clientes" },
  { label: "Fornecedores", href: "/fornecedores" },
  { label: "Vendedores", href: "/vendedores" },
  { label: "Produtos", href: "/produtos" },
  { label: "Estoque", href: "/estoque" },
  { label: "Produção", href: "/producao" },
  { label: "Financeiro", href: "/financeiro" },
  { label: "Fiscal", href: "#" },
  { label: "Relatórios", href: "#" },
  { label: "Configurações", href: "#" },
];

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand">Fábrica dos Coletes</div>
        <nav className="nav">
          {menu.map((item) => <a key={item.label} href={item.href}>{item.label}</a>)}
        </nav>
      </aside>
      <section className="content">
        <div className="topbar">
          <div>
            <h1>Dashboard</h1>
            <p className="muted">Visão geral operacional da Fábrica dos Coletes.</p>
          </div>
          <div className="userbox">
            <span>{session.nome}</span>
            <form action="/api/auth/logout" method="post">
              <button className="logout" type="submit">Sair</button>
            </form>
          </div>
        </div>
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
