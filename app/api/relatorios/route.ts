import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFinanceSchema();

  const url = new URL(request.url);
  const inicio = url.searchParams.get("inicio");
  const fim = url.searchParams.get("fim");
  const dataValida=(valor:string|null)=>!valor||(!Number.isNaN(Date.parse(valor))&&/^\d{4}-\d{2}-\d{2}T/.test(valor));
  if(!dataValida(inicio)||!dataValida(fim)||inicio&&fim&&new Date(inicio)>=new Date(fim)){
    return Response.json({ok:false,erro:"Intervalo de datas inválido."},{status:400});
  }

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

  const [vendas, produtos, estoque, financeiro, clientes] = await Promise.all([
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
      WHERE p.fase='VENDA' AND p.ativo=true AND p.status <> 'CANCELADA'
        ${inicio ? "AND COALESCE(p.data_fechamento,p.data_criacao) >= $1::timestamptz" : ""}
        ${fim ? "AND COALESCE(p.data_fechamento,p.data_criacao) < $" + params.length + "::timestamptz" : ""}
      GROUP BY pr.codigo, pr.nome
      ORDER BY valor_vendido DESC
      LIMIT 100
    `,params),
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
      WITH movimentos AS (
        SELECT pg.criado_em AS data, 'ENTRADA'::text AS natureza,pg.valor AS valor
          FROM pagamentos pg WHERE pg.forma <> 'CARTAO'
        UNION ALL
        SELECT rm.criado_em,'ENTRADA',rm.valor FROM recebimentos_manuais rm
        UNION ALL
        SELECT rc.data_repasse::timestamp AT TIME ZONE 'America/Sao_Paulo','ENTRADA',
          CASE WHEN COALESCE(rc.modo_taxa,'LIQUIDO')='SEPARAR' THEN COALESCE(rc.valor_bruto,rc.valor)
               ELSE COALESCE(rc.valor_liquido,rc.valor) END
          FROM repasses_cartao rc
        UNION ALL
        SELECT rc.data_repasse::timestamp AT TIME ZONE 'America/Sao_Paulo','SAIDA',COALESCE(rc.taxa,0)
          FROM repasses_cartao rc
          WHERE COALESCE(rc.modo_taxa,'LIQUIDO')='SEPARAR' AND COALESCE(rc.taxa,0)>0
        UNION ALL
        SELECT pp.criado_em,'SAIDA',pp.valor FROM pagamentos_contas_pagar pp
      )
      SELECT COALESCE(SUM(valor) FILTER (WHERE natureza='ENTRADA'),0) AS entradas,
             COALESCE(SUM(valor) FILTER (WHERE natureza='SAIDA'),0) AS saidas
      FROM movimentos
      WHERE 1=1
        ${inicio ? "AND data >= $1::timestamptz" : ""}
        ${fim ? "AND data < $" + params.length + "::timestamptz" : ""}
    `,params),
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
    clientes:clientes.rows[0] ?? {},
  });
}
