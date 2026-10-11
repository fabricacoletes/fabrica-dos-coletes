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
    return Response.json({ ok:false, erro:"Informe uma descrição e um valor positivo com no máximo duas casas decimais." }, { status:400 });
  }

  const atual = await db.query(
    "SELECT COALESCE(valor_pago,0) AS valor_pago FROM contas_receber WHERE id=$1",
    [id]
  );

  if (!atual.rowCount) return Response.json({ ok:false, erro:"Conta não encontrada." }, { status:404 });

  if (valor + 0.005 < Number(atual.rows[0].valor_pago)) {
    return Response.json({ ok:false, erro:"O valor total não pode ser menor que o valor já recebido." }, { status:400 });
  }

  const status =
    Number(atual.rows[0].valor_pago) <= 0 ? "PENDENTE" :
    Number(atual.rows[0].valor_pago) + 0.005 >= valor ? "PAGO" : "PARCIAL";

  await db.query(
    `UPDATE contas_receber SET
      cliente_id=$1, cliente_nome_manual=$2, descricao=$3, valor=$4,
      vencimento=$5, status=$6, observacoes=$7, atualizado_em=now()
      WHERE id=$8 AND COALESCE(origem,'MANUAL')='MANUAL'`,
    [
      body.cliente_id || null,
      body.cliente_id ? null : String(body.cliente_nome_manual ?? "").trim() || null,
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
    "SELECT count(*)::int AS total FROM recebimentos_manuais WHERE conta_receber_id=$1",
    [id]
  );

  if (pagamentos.rows[0].total > 0) {
    return Response.json(
      { ok:false, erro:"Esta conta possui recebimentos registrados e não pode ser excluída." },
      { status:409 }
    );
  }

  await db.query(
    "DELETE FROM contas_receber WHERE id=$1 AND COALESCE(origem,'MANUAL')='MANUAL'",
    [id]
  );

  return Response.json({ ok:true });
}

