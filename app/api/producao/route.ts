import {confirmarLeituraStatusUI92} from "@/lib/homologacao-producao-status";
import {falharLeituraProducaoUI91} from "@/lib/homologacao-producao-leitura";
import { getSession } from "@/lib/auth";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import {productionTodaySql} from "@/lib/production-date";
import { db } from "@/lib/db";

export async function GET(request: Request) {
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureProcessLifecycleSchema();
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const atrasados = url.searchParams.get("atrasados") === "1";

  const filtros:string[] = ["p.fase='VENDA'", "p.ativo=true", "p.status <> 'CANCELADA'"];
  const params:any[] = [];

  if (status) {
    params.push(status);
    filtros.push(`p.status=$${params.length}`);
  }

  if (atrasados) {
    filtros.push("p.data_prevista_entrega < "+productionTodaySql()+" AND p.status <> 'ENTREGUE'");
  }

  const result = await db.query(
    `
    SELECT
      p.id, p.numero, p.equipe_empresa, to_char(p.data_prevista_entrega,'YYYY-MM-DD') AS data_prevista_entrega, p.data_aprovacao_layout, p.status,
      p.valor_total, p.valor_pago, p.status_financeiro, p.forma_pagamento,
      p.reposicao, p.liberacao_financeira_manual, p.liberacao_financeira_motivo,
      p.atualizado_em,
      c.nome AS cliente_nome,
      v.nome AS vendedor_nome,
      COALESCE(SUM(pi.quantidade),0) AS quantidade_pecas
    FROM processos p
    LEFT JOIN clientes c ON c.id=p.cliente_id
    LEFT JOIN vendedores v ON v.id=p.vendedor_id
    LEFT JOIN processo_itens pi ON pi.processo_id=p.id
    WHERE ${filtros.join(" AND ")}
    GROUP BY p.id, c.nome, v.nome
    ORDER BY
      CASE p.status
        WHEN 'LAYOUT_APROVACAO' THEN 1
        WHEN 'PRENSA' THEN 2
        WHEN 'COSTURA' THEN 3
        WHEN 'MATERIAL_EM_LOJA' THEN 4
        WHEN 'ENTREGUE' THEN 5
        ELSE 6
      END,
      p.data_prevista_entrega NULLS LAST,
      p.numero DESC
    `,
    params
  );

  const contadores = await db.query(`
    SELECT
      COUNT(*) FILTER (WHERE status='LAYOUT_APROVACAO')::int AS layout_aprovacao,
      COUNT(*) FILTER (WHERE status='PRENSA')::int AS prensa,
      COUNT(*) FILTER (WHERE status='COSTURA')::int AS costura,
      COUNT(*) FILTER (WHERE status='MATERIAL_EM_LOJA')::int AS material_em_loja,
      COUNT(*) FILTER (WHERE status='ENTREGUE')::int AS entregue,
      COUNT(*) FILTER (
        WHERE data_prevista_entrega < ${productionTodaySql()} AND status <> 'ENTREGUE'
      )::int AS atrasados
    FROM processos
    WHERE fase='VENDA' AND ativo=true AND status <> 'CANCELADA'
  `);

  if(await falharLeituraProducaoUI91(session.userId))return Response.json({ok:false,erro:"Leitura fictícia temporariamente indisponível."},{status:503});
  await confirmarLeituraStatusUI92(session.userId);
  return Response.json({
    producao: result.rows,
    contadores: contadores.rows[0],
  });
}

