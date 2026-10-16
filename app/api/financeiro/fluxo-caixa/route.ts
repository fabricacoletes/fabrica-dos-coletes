import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET(request: Request) {
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();

  const url = new URL(request.url);
  const inicio = url.searchParams.get("inicio");
  const fim = url.searchParams.get("fim");

  const params:any[] = [];
  const conditions:string[] = [];

  if (inicio) {
    params.push(inicio);
    conditions.push(`data >= $${params.length}::timestamptz`);
  }

  if (fim) {
    params.push(fim);
    conditions.push(`data < $${params.length}::timestamptz`);
  }

  const where = conditions.length ? "WHERE " + conditions.join(" AND ") : "";

  const result = await db.query(
    `
    WITH movimentos AS (
      SELECT
        pg.id::text AS id,
        pg.criado_em AS data,
        'ENTRADA'::text AS natureza,
        'VENDA'::text AS origem,
        pg.valor::numeric AS valor,
        pg.forma,
        p.numero AS processo_numero,
        c.nome AS nome,
        pg.observacao
      FROM pagamentos pg
      JOIN processos p ON p.id=pg.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id
      WHERE pg.forma <> 'CARTAO'

      UNION ALL

      SELECT
        rm.id::text,
        rm.criado_em,
        'ENTRADA',
        'MANUAL',
        rm.valor,
        NULL::text,
        NULL::bigint,
        COALESCE(c.nome, cr.cliente_nome_manual),
        COALESCE(rm.observacao, cr.descricao)
      FROM recebimentos_manuais rm
      JOIN contas_receber cr ON cr.id=rm.conta_receber_id
      LEFT JOIN clientes c ON c.id=cr.cliente_id

      UNION ALL

      SELECT
        rc.id::text || '-entrada',
        (rc.data_repasse::timestamp AT TIME ZONE 'America/Sao_Paulo'),
        'ENTRADA',
        'CARTAO',
        CASE
          WHEN COALESCE(rc.modo_taxa,'LIQUIDO')='SEPARAR'
            THEN COALESCE(rc.valor_bruto,rc.valor)
          ELSE COALESCE(rc.valor_liquido,rc.valor)
        END,
        'CARTAO',
        p.numero,
        c.nome,
        rc.observacao
      FROM repasses_cartao rc
      LEFT JOIN processos p ON p.id=rc.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id

      UNION ALL

      SELECT
        rc.id::text || '-taxa',
        (rc.data_repasse::timestamp AT TIME ZONE 'America/Sao_Paulo'),
        'SAIDA',
        'TAXA_CARTAO',
        COALESCE(rc.taxa,0),
        'CARTAO',
        p.numero,
        c.nome,
        'Taxa da operadora de cartão'
      FROM repasses_cartao rc
      LEFT JOIN processos p ON p.id=rc.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id
      WHERE COALESCE(rc.modo_taxa,'LIQUIDO')='SEPARAR'
        AND COALESCE(rc.taxa,0) > 0

      UNION ALL

      SELECT
        pp.id::text,
        pp.criado_em,
        'SAIDA',
        'CONTA_PAGAR',
        pp.valor,
        NULL::text,
        NULL::bigint,
        f.nome_razao_social,
        COALESCE(pp.observacao, cp.descricao)
      FROM pagamentos_contas_pagar pp
      JOIN contas_pagar cp ON cp.id=pp.conta_pagar_id
      LEFT JOIN fornecedores f ON f.id=cp.fornecedor_id
    )
    SELECT *
    FROM movimentos
    ${where}
    ORDER BY data DESC
    `,
    params
  );

  const movimentos = result.rows;

  const entradas = movimentos
    .filter((m:any)=>m.natureza==="ENTRADA")
    .reduce((s:number,m:any)=>s+Number(m.valor||0),0);

  const saidas = movimentos
    .filter((m:any)=>m.natureza==="SAIDA")
    .reduce((s:number,m:any)=>s+Number(m.valor||0),0);

  return Response.json({
    movimentos,
    resumo:{
      entradas,
      saidas,
      saldo:entradas-saidas,
    }
  });
}
