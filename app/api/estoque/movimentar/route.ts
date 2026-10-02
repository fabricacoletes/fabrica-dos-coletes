import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { movimentarEstoque } from "@/lib/estoque";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  const body = await request.json().catch(() => null);
  const produtoId = String(body?.produto_id ?? "");
  const tipo = String(body?.tipo ?? "");
  const quantidade = Number(body?.quantidade);

  if (!produtoId || !["ENTRADA","AJUSTE_MANUAL"].includes(tipo) || !Number.isFinite(quantidade)) {
    return Response.json({ ok:false, erro:"Dados da movimentação inválidos." }, { status:400 });
  }

  if (quantidade < 0 && tipo === "ENTRADA") {
    return Response.json({ ok:false, erro:"A entrada não pode ser negativa." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");
    const resultado = await movimentarEstoque(client, {
      produtoId,
      tipo: tipo as "ENTRADA" | "AJUSTE_MANUAL",
      quantidade,
      fornecedorId: body.fornecedor_id || null,
      valor: body.valor === "" || body.valor == null ? null : Number(body.valor),
      usuarioId: session.userId,
      observacao: body.observacao || null,
    });
    await client.query("COMMIT");
    return Response.json({ ok:true, ...resultado });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível movimentar o estoque." }, { status:400 });
  } finally {
    client.release();
  }
}
