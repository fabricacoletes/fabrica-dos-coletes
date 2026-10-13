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
  const uuidValido=(valor:unknown)=>typeof valor==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(valor);
  const valor=body?.valor==null||body.valor===""?null:Number(body.valor);
  const fornecedorId=body?.fornecedor_id||null;

  if (!uuidValido(produtoId) || !["ENTRADA","AJUSTE_MANUAL"].includes(tipo) || body?.quantidade==null || body.quantidade==="" || !Number.isFinite(quantidade) || quantidade<0 || (valor!==null&&(!Number.isFinite(valor)||valor<0)) || (fornecedorId!==null&&!uuidValido(fornecedorId))) {
    return Response.json({ ok:false, erro:"Dados da movimentação inválidos." }, { status:400 });
  }

  if (quantidade < 0 && tipo === "ENTRADA") {
    return Response.json({ ok:false, erro:"A entrada não pode ser negativa." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config($1,$2,true)",["lock_timeout","3000ms"]);
    const resultado = await movimentarEstoque(client, {
      produtoId,
      tipo: tipo as "ENTRADA" | "AJUSTE_MANUAL",
      quantidade,
      fornecedorId,
      valor,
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
