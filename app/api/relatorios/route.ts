import {parseReportBounds} from "@/lib/report-period";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";
import { ensureFiscalSchema } from "@/lib/ensure-fiscal-schema";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  let bounds;
  try{bounds=parseReportBounds(new URL(request.url).searchParams)}catch(error){return Response.json({ok:false,erro:(error as Error).message},{status:400})}
  const {inicio,fim}=bounds;
  try{
  await Promise.all([ensureFinanceSchema(), ensureFiscalSchema()]);

  const params:any[] = [];
  const filtros:string[] = ["p.ativo=true"];

  if (inicio) {
    params.push(inicio);
    filtros.push(`COALESCE(p.data_fechamento,p.data_criacao) >= $${params.length}::timestamptz`);
  }

  if (fim) {
    params.push(fim);
    filtros.push(`COALESCE(p.data_fechamento,p.data_criacao) < $${params.length}::timestamptz`);
  }

  const [vendas, produtos, estoque, financeiro, fiscal, clientes] = await Promise.all([
    db.query(`
      SELECT
        p.numero, p.fase, p.status, p.status_financeiro, p.valor_total, p.valor_pago,
        p.data_criacao, p.data_fechamento, p.data_prevista_entrega,
        c.nome AS cliente_nome, v.nome AS vendedor_nome, p.equipe_empresa
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY p.numero DESC
      LIMIT 1000
    `, params),
    db.query(`
      SELECT
        pr.codigo, pr.nome,
        COALESCE(SUM(pi.quantidade),0) AS quantidade_vendida,
        COALESCE(SUM(pi.subtotal),0) AS valor_vendido
      FROM processo_itens pi
      JOIN processos p ON p.id=pi.processo_id
      LEFT JOIN produtos pr ON pr.id=pi.produto_id
      WHERE p.fase='VENDA' AND p.status <> 'CANCELADA' AND ${filtros.join(" AND ")}
      GROUP BY pr.codigo, pr.nome
      ORDER BY valor_vendido DESC
      LIMIT 100
    `, params),
    db.query(`
      SELECT
        p.codigo, p.nome, p.unidade,
        COALESCE(e.quantidade_atual,0) AS quantidade_atual,
        e.atualizado_em
      FROM produtos p
      LEFT JOIN estoque e ON e.produto_id=p.id
      WHERE p.ativo=true
      ORDER BY p.nome
    `),
    db.query(`
      SELECT
        COALESCE((SELECT SUM(valor) FROM pagamentos WHERE forma <> 'CARTAO'),0) +
        COALESCE((SELECT SUM(valor) FROM recebimentos_manuais),0) +
        COALESCE((SELECT SUM(
          CASE WHEN COALESCE(modo_taxa,'LIQUIDO')='SEPARAR'
            THEN COALESCE(valor_bruto,valor)
            ELSE COALESCE(valor_liquido,valor)
          END
        ) FROM repasses_cartao),0) AS entradas,
        COALESCE((SELECT SUM(valor) FROM pagamentos_contas_pagar),0) +
        COALESCE((SELECT SUM(COALESCE(taxa,0)) FROM repasses_cartao WHERE COALESCE(modo_taxa,'LIQUIDO')='SEPARAR'),0) AS saidas
    `),
    db.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status='RASCUNHO')::int AS rascunhos,
        COUNT(*) FILTER (WHERE status='AUTORIZADA')::int AS autorizadas,
        COUNT(*) FILTER (WHERE status IN ('ERRO','REJEITADA'))::int AS erros
      FROM fiscal_documentos
    `),
    db.query(`
      SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ativo=true)::int AS ativos
      FROM clientes
    `)
  ]);

  return Response.json({
    vendas:vendas.rows,
    produtos:produtos.rows,
    estoque:estoque.rows,
    financeiro:financeiro.rows[0] ?? {entradas:0,saidas:0},
    fiscal:fiscal.rows[0] ?? {},
    clientes:clientes.rows[0] ?? {},
  });
  }catch{return Response.json({ok:false,erro:"Não foi possível carregar os relatórios. Tente novamente."},{status:503})}
}
