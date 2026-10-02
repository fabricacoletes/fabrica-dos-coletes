import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureCaixaSchema } from "@/lib/ensure-caixa-schema";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  }

  await ensureCaixaSchema();

  const result = await db.query(
    "SELECT saldo_inicial, atualizado_em FROM caixa_configuracoes WHERE id=1"
  );

  return Response.json({
    saldo_inicial:Number(result.rows[0]?.saldo_inicial ?? 0),
    atualizado_em:result.rows[0]?.atualizado_em ?? null,
  });
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) {
    return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  }

  await ensureCaixaSchema();

  const body = await request.json().catch(() => null);
  const saldo = Number(body?.saldo_inicial);

  if (!Number.isFinite(saldo)) {
    return Response.json(
      { ok:false, erro:"Informe um saldo inicial válido." },
      { status:400 }
    );
  }

  await db.query(
    `UPDATE caixa_configuracoes
        SET saldo_inicial=$1, atualizado_por=$2, atualizado_em=now()
      WHERE id=1`,
    [saldo, session.userId]
  );

  return Response.json({ ok:true, saldo_inicial:saldo });
}
