import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";
import { ensureCaixaSchema } from "@/lib/ensure-caixa-schema";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import AppShell from "@/components/ui/AppShell";
import KpiCard from "@/components/ui/KpiCard";

const menu = [
  { label: "Dashboard", href: "/" },
  { label: "WhatsApp / Atendimentos", href: "#" },
  { label: "Calendário", href: "/calendario" },
  { label: "Orçamentos", href: "/orcamentos" },
  { label: "Vendas", href: "/vendas" },
  { label: "Concluídos", href: "/concluidos" },
  { label: "Clientes", href: "/clientes" },
  { label: "Vendedores", href: "/vendedores" },
  { label: "Produtos", href: "/produtos" },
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

  await Promise.all([ensureFinanceSchema(), ensureCaixaSchema(), ensureProcessLifecycleSchema()]);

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
        COUNT(*) FILTER (WHERE status='ENTREGUE')::int AS entregue,
        COUNT(*) FILTER (
          WHERE data_prevista_entrega < (now() AT TIME ZONE 'America/Bahia')::date
            AND status NOT IN ('ENTREGUE','CANCELADA')
        )::int AS atrasados
      FROM processos
      WHERE fase='VENDA' AND ativo=true
    `),
    db.query(`
      SELECT
        e.titulo,
        e.data_inicio,
        p.numero AS processo_numero,
        p.equipe_empresa,
        c.nome AS cliente_nome
      FROM eventos_calendario e
      LEFT JOIN processos p ON p.id=e.processo_id
      LEFT JOIN clientes c ON c.id=COALESCE(e.cliente_id,p.cliente_id)
      WHERE e.ativo=true
        AND e.concluido=false
        AND e.data_inicio >= now()
      ORDER BY e.data_inicio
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
    <AppShell title="Painel de Controle">
      <main className="content standalone bs-page dashboard-page">
        <div className="page-head bs-page-head">
          <div>
            <h1>Dashboard</h1>
            <p className="muted">Visão geral operacional da Fábrica dos Coletes.</p>
          </div>
          <div className="dashboard-welcome">Bem-vindo(a), <strong>{session.nome}</strong></div>
        </div>

        {session.usuario==="taina"&&<div className="bp-kpi-grid">
          <KpiCard label="Valor do Caixa" value={moeda(caixa)} tone="primary" icon="cash"/>
          <KpiCard label="A Receber Hoje" value={moeda(aReceberHoje)} tone="success" icon="receive"/>
          <KpiCard label="A Pagar Hoje" value={moeda(Number(pagarHoje.rows[0]?.total ?? 0))} tone="danger" icon="pay"/>
          <KpiCard label="Recebido no Mês" value={moeda(recebidoMes)} tone="accent" icon="calendar"/>
          <KpiCard label="Pago no Mês" value={moeda(Number(pagoMes.rows[0]?.total ?? 0) + Number(taxaCartaoMes.rows[0]?.total ?? 0))} tone="secondary" icon="calendar"/>
        </div>}

        <div className="dashboard-grid">
          <section className="bp-panel">
            <div className="bp-panel-head">
              <h2>Produção</h2>
              <a className="primary" href="/vendas" data-ui-action="neutral">Abrir Vendas</a>
            </div>
            <div className="production-status-grid">
              <div><span>Layout Aprovação</span><strong>{p.layout_aprovacao ?? 0}</strong></div>
              <div><span>Prensa</span><strong>{p.prensa ?? 0}</strong></div>
              <div><span>Costura</span><strong>{p.costura ?? 0}</strong></div>
              <div><span>Material em Loja</span><strong>{p.material_em_loja ?? 0}</strong></div>
              <div><span>Material Entregue</span><strong>{p.entregue ?? 0}</strong></div>
              <div className="danger"><span>Atrasados</span><strong>{p.atrasados ?? 0}</strong></div>
            </div>
          </section>

          <section className="bp-panel">
            <div className="bp-panel-head">
              <h2>Próximos Compromissos</h2>
              <a className="primary" href="/calendario" data-ui-action="add">+ Adicionar</a>
            </div>
            {compromissos.rows.length ? (
              <div className="dashboard-events">
                {compromissos.rows.map((e:any)=>(
                  <div className="dashboard-event" key={e.titulo+"-"+e.data_inicio}>
                    <div className="dashboard-event-date">
                      <strong>{new Date(e.data_inicio).toLocaleDateString("pt-BR",{timeZone:"America/Bahia",day:"2-digit"})}</strong>
                      <span>{new Date(e.data_inicio).toLocaleDateString("pt-BR",{timeZone:"America/Bahia",month:"short"})}</span>
                    </div>
                    <div>
                      <strong>{e.equipe_empresa||e.titulo}</strong>
                      {(e.processo_numero||e.cliente_nome)?<span>
                        {[e.processo_numero?"Pedido #"+e.processo_numero:null,e.cliente_nome].filter(Boolean).join(" · ")}
                      </span>:null}
                      <span>{new Date(e.data_inicio).toLocaleString("pt-BR",{timeZone:"America/Bahia"})}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : <div className="dashboard-empty">Nenhum compromisso futuro cadastrado.</div>}
          </section>
        </div>
      </main>
    </AppShell>
  );
}


