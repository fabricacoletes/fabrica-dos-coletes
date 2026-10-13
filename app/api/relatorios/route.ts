import {queryReportSales,reportProcessFilter} from "@/lib/report-sales-query";
import {queryReportFiscal} from "@/lib/report-fiscal-query";
import {queryReportFinance} from "@/lib/report-finance-query";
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
  try{
  await Promise.all([ensureFinanceSchema(), ensureFiscalSchema()]);

  const {params,where}=reportProcessFilter(bounds);
  const [vendas, produtos, estoque, financeiro, fiscal, clientes] = await Promise.all([
    queryReportSales(db,bounds),
    db.query(`
      SELECT
        pr.codigo, pr.nome,
        COALESCE(SUM(pi.quantidade),0) AS quantidade_vendida,
        COALESCE(SUM(pi.subtotal),0) AS valor_vendido
      FROM processo_itens pi
      JOIN processos p ON p.id=pi.processo_id
      LEFT JOIN produtos pr ON pr.id=pi.produto_id
      WHERE p.fase='VENDA' AND p.status <> 'CANCELADA' AND ${where}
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
    queryReportFinance(db,bounds),
    queryReportFiscal(db,bounds),
    db.query(`
      SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ativo=true)::int AS ativos
      FROM clientes
    `)
  ]);

  return Response.json({
    vendas:vendas.rows,
    resumo:vendas.resumo,
    lista_processos:{mostrados:vendas.rows.length,total:vendas.resumo.processos,limite:vendas.limite},
    produtos:produtos.rows,
    estoque:estoque.rows,
    financeiro:financeiro.rows[0] ?? {entradas:0,saidas:0},
    fiscal:fiscal.rows[0] ?? {},
    clientes:clientes.rows[0] ?? {},
  });
  }catch{return Response.json({ok:false,erro:"Não foi possível carregar os relatórios. Tente novamente."},{status:503})}
}
