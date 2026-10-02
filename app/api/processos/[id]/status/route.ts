import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { movimentarEstoque } from "@/lib/estoque";
import { validarAvancoStatus } from "@/lib/processo";

const STATUS_VALIDOS = new Set([
  "LAYOUT_APROVACAO",
  "PRENSA",
  "COSTURA",
  "MATERIAL_EM_LOJA",
  "ENTREGUE",
  "CANCELADA",
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const novoStatus = String(body?.status ?? "").toUpperCase();

  if (!STATUS_VALIDOS.has(novoStatus)) {
    return Response.json({ ok:false, erro:"Status inválido." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const processoResult = await client.query(
      `SELECT id, numero, status, valor_total, valor_pago, forma_pagamento,
              reposicao, estoque_baixado_em
         FROM processos
        WHERE id=$1
        FOR UPDATE`,
      [id]
    );

    if (!processoResult.rowCount) {
      throw new Error("Processo não encontrado.");
    }

    const processo = processoResult.rows[0];

    validarAvancoStatus({
      statusAtual: processo.status,
      novoStatus,
      formaPagamento: processo.forma_pagamento,
      valorTotal: Number(processo.valor_total ?? 0),
      valorPago: Number(processo.valor_pago ?? 0),
      reposicao: Boolean(processo.reposicao),
    });

    if (novoStatus === "PRENSA" && !processo.estoque_baixado_em) {
      const itens = await client.query(
        `SELECT produto_id, SUM(quantidade)::numeric AS quantidade
           FROM processo_itens
          WHERE processo_id=$1
            AND produto_id IS NOT NULL
          GROUP BY produto_id`,
        [id]
      );

      for (const item of itens.rows) {
        await movimentarEstoque(client, {
          produtoId: item.produto_id,
          tipo: "SAIDA_AUTOMATICA",
          quantidade: Number(item.quantidade),
          usuarioId: session.userId,
          observacao: `Saída automática ao liberar processo #${processo.numero} para Prensa`,
        });
      }

      await client.query(
        "UPDATE processos SET estoque_baixado_em=now() WHERE id=$1",
        [id]
      );
    }

    await client.query(
      "UPDATE processos SET status=$1, atualizado_em=now() WHERE id=$2",
      [novoStatus, id]
    );

    await client.query(
      `INSERT INTO processo_historico
        (processo_id, tipo_evento, descricao, usuario_id, dados_anteriores, dados_novos)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        id,
        "STATUS",
        `Status alterado para ${novoStatus}`,
        session.userId,
        { status: processo.status },
        { status: novoStatus },
      ]
    );

    await client.query("COMMIT");
    return Response.json({ ok:true, status:novoStatus });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json(
      { ok:false, erro:error?.message ?? "Não foi possível alterar o status." },
      { status:400 }
    );
  } finally {
    client.release();
  }
}
