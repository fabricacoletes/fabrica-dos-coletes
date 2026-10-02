import { db } from "@/lib/db";

export async function PUT(request: Request, context: { params: Promise<{ id:string }> }) {
  const { id } = await context.params;
  const body = await request.json().catch(() => null);

  if (!body?.titulo?.trim() || !body?.data_inicio) {
    return Response.json({ ok:false, erro:"Título e data são obrigatórios." }, { status:400 });
  }

  await db.query(
    `UPDATE eventos_calendario SET
      titulo=$1, tipo=$2, data_inicio=$3, data_fim=$4, descricao=$5,
      cliente_id=$6, processo_id=$7, concluido=$8, atualizado_em=now()
      WHERE id=$9`,
    [
      body.titulo.trim(),
      body.tipo || "MANUAL",
      body.data_inicio,
      body.data_fim || null,
      body.descricao || null,
      body.cliente_id || null,
      body.processo_id || null,
      Boolean(body.concluido),
      id,
    ]
  );

  return Response.json({ ok:true });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id:string }> }) {
  const { id } = await context.params;
  await db.query("UPDATE eventos_calendario SET ativo=false, atualizado_em=now() WHERE id=$1", [id]);
  return Response.json({ ok:true });
}
