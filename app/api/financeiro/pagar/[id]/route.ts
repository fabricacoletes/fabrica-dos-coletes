import { financeAccountValue } from "@/lib/finance-account-value";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const descricao = String(body?.descricao ?? "").trim();
  const valor = financeAccountValue(body?.valor);

  if (!descricao || valor === null) {
    return Response.json(
      { ok:false, erro:"Informe uma descrição e um valor positivo com no máximo duas casas decimais." },
      { status:400 }
    );
  }

  const atual = await db.query(
    "SELECT COALESCE(valor_pago,0) AS valor_pago FROM contas_pagar WHERE id=$1",
    [id]
  );

  if (!atual.rowCount) {
    return Response.json({ ok:false, erro:"Conta não encontrada." }, { status:404 });
  }

  const pago = Number(atual.rows[0].valor_pago);

  if (valor + 0.005 < pago) {
    return Response.json(
      { ok:false, erro:"O valor total não pode ser menor que o valor já pago." },
      { status:400 }
    );
  }

  const status =
    pago <= 0 ? "PENDENTE" :
    pago + 0.005 >= valor ? "PAGO" : "PARCIAL";

  await db.query(
    `UPDATE contas_pagar SET
      fornecedor_id=$1, descricao=$2, valor=$3, vencimento=$4,
      status=$5, observacoes=$6, atualizado_em=now()
      WHERE id=$7`,
    [
      body.fornecedor_id || null,
      descricao,
      valor,
      body.vencimento || null,
      status,
      body.observacoes || null,
      id,
    ]
  );

  return Response.json({ ok:true });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id:string }> }
) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();

  const { id } = await context.params;

  const pagamentos = await db.query(
    "SELECT count(*)::int AS total FROM pagamentos_contas_pagar WHERE conta_pagar_id=$1",
    [id]
  );

  if (pagamentos.rows[0].total > 0) {
    return Response.json(
      { ok:false, erro:"Esta conta possui pagamentos registrados e não pode ser excluída." },
      { status:409 }
    );
  }

  await db.query("DELETE FROM contas_pagar WHERE id=$1", [id]);

  return Response.json({ ok:true });
}

