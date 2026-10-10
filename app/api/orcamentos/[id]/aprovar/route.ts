import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { converterOrcamento } from "@/lib/orcamento-conversao";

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

    const resultado = await converterOrcamento(client,id,session.userId,formaPagamento,parcelas,reposicao);


    await client.query("COMMIT");

    return Response.json(resultado);
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível aprovar." }, { status:400 });
  } finally {
    client.release();
  }
}

