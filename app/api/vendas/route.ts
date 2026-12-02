import { calcularStatusFinanceiro } from "@/lib/financeiro";
import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { db } from "@/lib/db";
import { normalizarStatusPedido } from "@/lib/order-stage-names";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";

export async function GET(request:Request) {
  const situacao=new URL(request.url).searchParams.get("situacao")||"ativas";
  if(!["ativas","concluidos"].includes(situacao))return Response.json({erro:"Situação inválida."},{status:400});
  await Promise.all([ensureProcessLifecycleSchema(),ensureCommercialNamesNormalized()]);
  const result = await db.query(`
    SELECT
      p.id, p.numero, p.data_criacao, p.data_fechamento, p.data_prevista_entrega, p.data_aprovacao_layout, p.status,
      CASE WHEN p.status='ENTREGUE' THEN (
        SELECT (h.criado_em AT TIME ZONE 'America/Bahia')::date::text
        FROM processo_historico h
        WHERE h.processo_id=p.id
          AND h.dados_novos->>'status'='ENTREGUE'
          AND (h.dados_anteriores->>'status') IS DISTINCT FROM 'ENTREGUE'
        ORDER BY h.criado_em DESC LIMIT 1
      ) END AS data_entrega,
      p.valor_total, COALESCE((SELECT SUM(pg.valor) FROM pagamentos pg WHERE pg.processo_id=p.id),0) AS valor_pago, p.forma_pagamento,
      (to_jsonb(p)->>'valor_entrada_acordado') AS valor_entrada_acordado,
      p.parcelas_cartao, p.reposicao, p.equipe_empresa, p.vendedor_id,
      p.liberacao_financeira_manual, p.liberacao_financeira_motivo, p.atualizado_em,
      c.nome AS cliente_nome, c.whatsapp AS cliente_whatsapp, c.cpf_cnpj AS cliente_cpf_cnpj,
      v.nome AS vendedor_nome,
      COALESCE(SUM(pi.quantidade),0) AS quantidade_pecas
    FROM processos p
    LEFT JOIN clientes c ON c.id=p.cliente_id
    LEFT JOIN vendedores v ON v.id=p.vendedor_id AND ${vendedorComercialSql('v')}
    LEFT JOIN processo_itens pi ON pi.processo_id=p.id
    WHERE p.fase='VENDA' AND p.ativo=true
      AND (CASE WHEN $1::boolean THEN p.status IN ('MATERIAL_EM_LOJA','ENTREGUE','CANCELADA') ELSE p.status IS NULL OR p.status NOT IN ('MATERIAL_EM_LOJA','ENTREGUE','CANCELADA') END)
    GROUP BY p.id, c.nome, c.whatsapp, c.cpf_cnpj, v.nome
    ORDER BY p.numero DESC
  `,[situacao==="concluidos"]);

  return Response.json({ vendas: result.rows.map((v:any)=>({...v,status:normalizarStatusPedido(v.status),status_financeiro:calcularStatusFinanceiro(Number(v.valor_total),Number(v.valor_pago))})) });
}




