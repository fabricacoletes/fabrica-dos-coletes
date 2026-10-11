import { getSession } from "@/lib/auth";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { db } from "@/lib/db";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";

export async function GET() {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await Promise.all([ensureProcessLifecycleSchema(),ensureCommercialNamesNormalized()]);
  const result = await db.query(`
    SELECT
      p.id, p.numero, p.data_fechamento, p.data_prevista_entrega, p.data_aprovacao_layout, p.status,
      p.valor_total, p.valor_pago, p.valor_entrada_acordado, p.status_financeiro, p.forma_pagamento,
      p.parcelas_cartao, p.reposicao, p.equipe_empresa, p.vendedor_id,
      p.liberacao_financeira_manual, p.liberacao_financeira_motivo, p.atualizado_em,
      c.nome AS cliente_nome, c.whatsapp AS cliente_whatsapp,
      v.nome AS vendedor_nome,
      COALESCE(SUM(pi.quantidade),0) AS quantidade_pecas
    FROM processos p
    LEFT JOIN clientes c ON c.id=p.cliente_id
    LEFT JOIN vendedores v ON v.id=p.vendedor_id
    LEFT JOIN processo_itens pi ON pi.processo_id=p.id
    WHERE p.fase='VENDA' AND p.ativo=true
    GROUP BY p.id, c.nome, c.whatsapp, v.nome
    ORDER BY p.numero DESC
  `);

  return Response.json({ vendas: result.rows });
}
