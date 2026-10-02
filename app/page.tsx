import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";
import { ensureCaixaSchema } from "@/lib/ensure-caixa-schema";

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
  { label: "Fiscal", href: "/fiscal" },
  { label: "Relatórios", href: "/relatorios" },
  { label: "Configurações", href: "/configuracoes" },
];

function moeda(v:number){
  return v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");

  await Promise.all([ensureFinanceSchema(), ensureCaixaSchema()]);

  const [
    saldoInicial,
    entradasVendas,
    entradasManuais,
    entradasCartao,
    saidas,
    receberHojeVendas,
    receberHojeManual,
    pagarHoje,
    recebidoMesVendas,
    recebidoMesManual,
    pagoMes,
    producao,
    compromissos,
  ] = await Promise.all([
    db.query("SELECT saldo_inicial FROM caixa_configuracoes WHERE id=1"),
    db.query("SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos WHERE forma <> 'CARTAO'"),
    db.query("SELECT COALESCE(SUM(valor),0) AS total FROM recebimentos_manuais"),
    db.query(`
      SELECT COALESCE(SUM(
        CASE
          WHEN COALESCE(modo_taxa,'LIQUIDO')='SEPARAR'
            THEN COALESCE(valor_bruto,valor)
          ELSE COALESCE(valor_liquido,valor)
        END
      ),0) AS total
      FROM repasses_cartao
    `),
    db.query(`
      SELECT
        COALESCE((SELECT SUM(valor) FROM pagamentos_contas_pagar),0) +
        COALESCE((SELECT SUM(COALESCE(taxa,0)) FROM repasses_cartao WHERE COALESCE(modo_taxa,'LIQUIDO')='SEPARAR'),0)
        AS total
    `),
    db.query(`
      SELECT COALESCE(SUM(GREATEST(valor_total-COALESCE(valor_pago,0),0)),0) AS total
      FROM processos
      WHERE fase='VENDA'
        AND ativo=true
        AND status <> 'CANCELADA'
        AND data_prevista_entrega = (now() AT TIME ZONE 'America/Bahia')::date
    `),
    db.query(`
      SELECT COALESCE(SUM(GREATEST(valor-COALESCE(valor_pago,0),0)),0) AS total
      FROM contas_receber
      WHERE COALESCE(origem,'MANUAL')='MANUAL'
        AND vencimento = (now() AT TIME ZONE 'America/Bahia')::date
        AND COALESCE(valor_pago,0) < valor
    `),
    db.query(`
      SELECT COALESCE(SUM(GREATEST(valor-COALESCE(valor_pago,0),0)),0) AS total
      FROM contas_pagar
      WHERE vencimento = (now() AT TIME ZONE 'America/Bahia')::date
        AND COALESCE(valor_pago,0) < valor
    `),
    db.query(`
      SELECT COALESCE(SUM(valor),0) AS total
      FROM pagamentos
      WHERE forma <> 'CARTAO'
        AND date_trunc('month', criado_em AT TIME ZONE 'America/Bahia')
            = date_trunc('month', now() AT TIME ZONE 'America/Bahia')
    `),
    db.query(`
      SELECT COALESCE(SUM(valor),0) AS total
      FROM recebimentos_manuais
      WHERE date_trunc('month', criado_em AT TIME ZONE 'America/Bahia')
            = date_trunc('month', now() AT TIME ZONE 'America/Bahia')
    `),
    db.query(`
      SELECT COALESCE(SUM(valor),0) AS total
      FROM pagamentos_contas_pagar
      WHERE date_trunc('month', criado_em AT TIME ZONE 'America/Bahia')
            = date_trunc('month', now() AT TIME ZONE 'America/Bahia')
    `),
    db.query(`
      SELECT
        COUNT(*) FILTER (WHERE status='LAYOUT_APROVACAO')::int AS layout_aprovacao,
        COUNT(*) FILTER (WHERE status='PRENSA')::int AS prensa,
        COUNT(*) FILTER (WHERE status='COSTURA')::int AS costura,
        COUNT(*) FILTER (WHERE status='MATERIAL_EM_LOJA')::int AS material_em_loja,
        COUNT(*) FILTER (
          WHERE data_prevista_entrega < (now() AT TIME ZONE 'America/Bahia')::date
            AND status NOT IN ('ENTREGUE','CANCELADA')
        )::int AS atrasados
      FROM processos
      WHERE fase='VENDA' AND ativo=true
    `),
    db.query(`
      SELECT titulo, data_inicio
      FROM eventos_calendario
      WHERE ativo=true
        AND concluido=false
        AND data_inicio >= now()
      ORDER BY data_inicio
      LIMIT 5
    `)
  ]);

  const caixa =
    Number(saldoInicial.rows[0]?.saldo_inicial ?? 0) +
    Number(entradasVendas.rows[0]?.total ?? 0) +
    Number(entradasManuais.rows[0]?.total ?? 0) +
    Number(entradasCartao.rows[0]?.total ?? 0) -
    Number(saidas.rows[0]?.total ?? 0);

  const aReceberHoje =
    Number(receberHojeVendas.rows[0]?.total ?? 0) +
    Number(receberHojeManual.rows[0]?.total ?? 0);

  const [recebidoMesCartao, taxaCartaoMes] = await Promise.all([
    db.query(`
      SELECT COALESCE(SUM(
        CASE
          WHEN COALESCE(modo_taxa,'LIQUIDO')='SEPARAR'
            THEN COALESCE(valor_bruto,valor)
          ELSE COALESCE(valor_liquido,valor)
        END
      ),0) AS total
      FROM repasses_cartao
      WHERE date_trunc('month', data_repasse::timestamp)
            = date_trunc('month', now() AT TIME ZONE 'America/Bahia')
    `),
    db.query(`
      SELECT COALESCE(SUM(COALESCE(taxa,0)),0) AS total
      FROM repasses_cartao
      WHERE COALESCE(modo_taxa,'LIQUIDO')='SEPARAR'
        AND date_trunc('month', data_repasse::timestamp)
            = date_trunc('month', now() AT TIME ZONE 'America/Bahia')
    `)
  ]);

  const recebidoMes =
    Number(recebidoMesVendas.rows[0]?.total ?? 0) +
    Number(recebidoMesManual.rows[0]?.total ?? 0) +
    Number(recebidoMesCartao.rows[0]?.total ?? 0);

  const p = producao.rows[0] ?? {};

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
          <div className="card"><h3>Valor do Caixa</h3><strong>{moeda(caixa)}</strong></div>
          <div className="card"><h3>A receber hoje</h3><strong>{moeda(aReceberHoje)}</strong></div>
          <div className="card"><h3>A pagar hoje</h3><strong>{moeda(Number(pagarHoje.rows[0]?.total ?? 0))}</strong></div>
          <div className="card"><h3>Recebido no mês</h3><strong>{moeda(recebidoMes)}</strong></div>
          <div className="card"><h3>Pago no mês</h3><strong>{moeda(Number(pagoMes.rows[0]?.total ?? 0) + Number(taxaCartaoMes.rows[0]?.total ?? 0))}</strong></div>
          <div className="card"><h3>Layout aprovação</h3><strong>{p.layout_aprovacao ?? 0}</strong></div>
          <div className="card"><h3>Prensa</h3><strong>{p.prensa ?? 0}</strong></div>
          <div className="card"><h3>Costura</h3><strong>{p.costura ?? 0}</strong></div>
          <div className="card"><h3>Material em loja</h3><strong>{p.material_em_loja ?? 0}</strong></div>
          <div className="card"><h3>Atrasados</h3><strong>{p.atrasados ?? 0}</strong></div>
        </div>

        <div className="card" style={{marginTop:24}}>
          <div className="page-head" style={{marginBottom:10}}>
            <div>
              <h2>Próximos compromissos</h2>
              <p className="muted">Eventos abertos do calendário.</p>
            </div>
            <a href="/calendario">Abrir calendário</a>
          </div>

          {compromissos.rows.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Data</th><th>Compromisso</th></tr></thead>
                <tbody>
                  {compromissos.rows.map((e:any)=>(
                    <tr key={e.titulo+"-"+e.data_inicio}>
                      <td>{new Date(e.data_inicio).toLocaleString("pt-BR",{timeZone:"America/Bahia"})}</td>
                      <td>{e.titulo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="muted">Nenhum compromisso futuro cadastrado.</p>}
        </div>
      </section>
    </main>
  );
}
