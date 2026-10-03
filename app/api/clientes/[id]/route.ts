import { db } from "@/lib/db";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureClientPhotoSchema();
  const { id } = await context.params;
  const body = await request.json().catch(() => null);

  if (!body?.nome?.trim()) {
    return Response.json({ ok: false, erro: "Nome é obrigatório." }, { status: 400 });
  }

  await db.query(
    `UPDATE clientes SET
      tipo_pessoa=$1, nome=$2, cpf_cnpj=$3, email=$4, telefone=$5, whatsapp=$6,
      equipe_empresa=$7, vendedor_padrao_id=$8, endereco_tipo=$9, cep=$10,
      logradouro=$11, numero=$12, complemento=$13, bairro=$14, cidade=$15,
      uf=$16, observacoes=$17, foto_url=$18, recebe_campanhas=$19, ativo=$20, atualizado_em=now()
      WHERE id=$21`,
    [
      body.tipo_pessoa || null,
      body.nome.trim(),
      body.cpf_cnpj || null,
      body.email || null,
      body.telefone || null,
      body.whatsapp || null,
      body.equipe_empresa || null,
      body.vendedor_padrao_id || null,
      body.endereco_tipo || null,
      body.cep || null,
      body.logradouro || null,
      body.numero || null,
      body.complemento || null,
      body.bairro || null,
      body.cidade || null,
      body.uf || null,
      body.observacoes || null,
      body.foto_url || null,
      body.recebe_campanhas !== false,
      body.ativo !== false,
      id,
    ]
  );

  return Response.json({ ok: true });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  const linked = await db.query(
    "SELECT count(*)::int AS total FROM processos WHERE cliente_id=$1",
    [id]
  );

  if (linked.rows[0].total > 0) {
    return Response.json(
      { ok: false, erro: "Este cliente possui orçamento ou venda vinculada e não pode ser excluído." },
      { status: 409 }
    );
  }

  await db.query("DELETE FROM clientes WHERE id=$1", [id]);
  return Response.json({ ok: true });
}
