import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const formaPagamento = String(body?.forma_pagamento ?? "").toUpperCase();
  const parcelas = Number(body?.parcelas_cartao ?? 1);
  const reposicao = Boolean(body?.reposicao);

  if (!["PIX","CARTAO"].includes(formaPagamento)) {
    return Response.json({ ok:false, erro:"Selecione PIX ou cartão." }, { status:400 });
  }

  if (formaPagamento === "CARTAO" && (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > 3)) {
    return Response.json({ ok:false, erro:"Cartão permite de 1 a 3 parcelas." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const atual = await client.query(
      "SELECT fase, numero FROM processos WHERE id=$1 FOR UPDATE",
      [id]
    );

    if (!atual.rowCount) throw new Error("Orçamento não encontrado.");
    if (atual.rows[0].fase !== "ORCAMENTO") throw new Error("Este orçamento já foi convertido.");

    await client.query(
      `UPDATE processos
          SET fase='VENDA',
              status='LAYOUT_APROVACAO',
              data_fechamento=now(),
              forma_pagamento=$1,
              parcelas_cartao=$2,
              reposicao=$3,
              atualizado_em=now()
        WHERE id=$4`,
      [
        formaPagamento,
        formaPagamento === "CARTAO" ? parcelas : null,
        reposicao,
        id,
      ]
    );

    await client.query(
      `INSERT INTO processo_historico
        (processo_id, tipo_evento, descricao, usuario_id, dados_anteriores, dados_novos)
       VALUES ($1,'CONVERSAO','Orçamento aprovado e convertido em venda',$2,$3,$4)`,
      [
        id,
        session.userId,
        { fase:"ORCAMENTO" },
        { fase:"VENDA", status:"LAYOUT_APROVACAO", forma_pagamento:formaPagamento, reposicao },
      ]
    );

    await client.query("COMMIT");

    return Response.json({ ok:true, numero:atual.rows[0].numero });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível aprovar." }, { status:400 });
  } finally {
    client.release();
  }
}
