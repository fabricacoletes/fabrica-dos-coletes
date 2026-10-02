import { db } from "@/lib/db";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET(request: Request) {
  await ensureFinanceSchema();

  const url = new URL(request.url);
  const inicio = url.searchParams.get("inicio");
  const fim = url.searchParams.get("fim");

  const filtrosVenda:string[] = [];
  const filtrosManual:string[] = [];
  const filtrosPagar:string[] = [];
  const paramsVenda:any[] = [];
  const paramsManual:any[] = [];
  const paramsPagar:any[] = [];

  if (inicio) {
    paramsVenda.push(inicio);
    paramsManual.push(inicio);
    paramsPagar.push(inicio);
    filtrosVenda.push(`pg.criado_em >= $${paramsVenda.length}::timestamptz`);
    filtrosManual.push(`rm.criado_em >= $${paramsManual.length}::timestamptz`);
    filtrosPagar.push(`pp.criado_em >= $${paramsPagar.length}::timestamptz`);
  }

  if (fim) {
    paramsVenda.push(fim);
    paramsManual.push(fim);
    paramsPagar.push(fim);
    filtrosVenda.push(`pg.criado_em < $${paramsVenda.length}::timestamptz`);
    filtrosManual.push(`rm.criado_em < $${paramsManual.length}::timestamptz`);
    filtrosPagar.push(`pp.criado_em < $${paramsPagar.length}::timestamptz`);
  }

  const [vendas, manuais, saidas] = await Promise.all([
    db.query(
      `SELECT
        pg.id::text AS id,
        pg.criado_em AS data,
        'ENTRADA'::text AS natureza,
        'VENDA'::text AS origem,
        pg.valor,
        pg.forma,
        p.numero AS processo_numero,
        c.nome AS nome,
        pg.observacao
      FROM pagamentos pg
      JOIN processos p ON p.id=pg.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id
      ${filtrosVenda.length ? "WHERE "+filtrosVenda.join(" AND ") : ""}
      ORDER BY pg.criado_em DESC`,
      paramsVenda
    ),
    db.query(
      `SELECT
        rm.id::text AS id,
        rm.criado_em AS data,
        'ENTRADA'::text AS natureza,
        'MANUAL'::text AS origem,
        rm.valor,
        NULL::text AS forma,
        NULL::bigint AS processo_numero,
        COALESCE(c.nome, cr.cliente_nome_manual) AS nome,
        COALESCE(rm.observacao, cr.descricao) AS observacao
      FROM recebimentos_manuais rm
      JOIN contas_receber cr ON cr.id=rm.conta_receber_id
      LEFT JOIN clientes c ON c.id=cr.cliente_id
      ${filtrosManual.length ? "WHERE "+filtrosManual.join(" AND ") : ""}
      ORDER BY rm.criado_em DESC`,
      paramsManual
    ),
    db.query(
      `SELECT
        pp.id::text AS id,
        pp.criado_em AS data,
        'SAIDA'::text AS natureza,
        'CONTA_PAGAR'::text AS origem,
        pp.valor,
        NULL::text AS forma,
        NULL::bigint AS processo_numero,
        f.nome_razao_social AS nome,
        COALESCE(pp.observacao, cp.descricao) AS observacao
      FROM pagamentos_contas_pagar pp
      JOIN contas_pagar cp ON cp.id=pp.conta_pagar_id
      LEFT JOIN fornecedores f ON f.id=cp.fornecedor_id
      ${filtrosPagar.length ? "WHERE "+filtrosPagar.join(" AND ") : ""}
      ORDER BY pp.criado_em DESC`,
      paramsPagar
    )
  ]);

  const movimentos = [...vendas.rows, ...manuais.rows, ...saidas.rows]
    .sort((a:any,b:any)=>new Date(b.data).getTime()-new Date(a.data).getTime());

  const entradas = movimentos
    .filter((m:any)=>m.natureza==="ENTRADA")
    .reduce((s:number,m:any)=>s+Number(m.valor||0),0);

  const saidasTotal = movimentos
    .filter((m:any)=>m.natureza==="SAIDA")
    .reduce((s:number,m:any)=>s+Number(m.valor||0),0);

  return Response.json({
    movimentos,
    resumo:{
      entradas,
      saidas:saidasTotal,
      saldo:entradas-saidasTotal,
    }
  });
}
