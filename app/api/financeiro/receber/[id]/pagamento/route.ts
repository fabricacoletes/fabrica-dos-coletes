import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function POST(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFinanceSchema();

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const valor = Number(body?.valor);

  if ((typeof body?.valor !== "number" && typeof body?.valor !== "string") || !Number.isFinite(valor) || valor <= 0 || !Number.isSafeInteger(Math.round(valor * 100)) || Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-7) {
    return Response.json({ ok:false, erro:"Informe um valor válido." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const atual = await client.query(
      `SELECT valor, COALESCE(valor_pago,0) AS valor_pago
         FROM contas_receber
        WHERE id=$1 AND COALESCE(origem,'MANUAL')='MANUAL'
        FOR UPDATE`,
      [id]
    );

    if (!atual.rowCount) throw new Error("Conta a receber não encontrada.");

    const total = Number(atual.rows[0].valor);
    const pago = Number(atual.rows[0].valor_pago);
    const saldo = Math.max(0, total - pago);

    if (valor > saldo + 0.005) {
      throw new Error("O valor recebido é maior que o saldo da conta.");
    }

    const novoPago = Math.min(total, pago + valor);
    const status = novoPago + 0.005 >= total ? "PAGO" : "PARCIAL";

    await client.query(
      `INSERT INTO recebimentos_manuais
        (conta_receber_id, valor, observacao, registrado_por)
       VALUES ($1,$2,$3,$4)`,
      [id, valor, body.observacao || null, session.userId]
    );

    await client.query(
      `UPDATE contas_receber
          SET valor_pago=$1, status=$2, atualizado_em=now()
        WHERE id=$3`,
      [novoPago, status, id]
    );

    await client.query("COMMIT");

    return Response.json({
      ok:true,
      valor_pago:novoPago,
      saldo:Math.max(0,total-novoPago),
      status,
    });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível registrar o recebimento." }, { status:400 });
  } finally {
    client.release();
  }
}

