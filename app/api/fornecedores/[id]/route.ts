import { ensureHomologacaoCadastrosSchema } from "@/lib/ensure-homologacao-cadastros-schema";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatPhone } from "@/lib/phone";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureHomologacaoCadastrosSchema();
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body?.nome_razao_social?.trim()) {
    return Response.json({ ok: false, erro: "Nome / razão social é obrigatório." }, { status: 400 });
  }
  await db.query(
    `UPDATE fornecedores SET
      nome_razao_social=$1, nome_fantasia=$2, cpf_cnpj=$3, telefone=$4, whatsapp=$5,
      email=$6, contato=$7, cep=$8, logradouro=$9, numero=$10, complemento=$11,
      bairro=$12, cidade=$13, uf=$14, tipo=$15, observacoes=$16, ativo=$17, atualizado_em=now()
      WHERE id=$18`,
    [
      body.nome_razao_social.trim(), body.nome_fantasia || null, body.cpf_cnpj || null,
      body.telefone ? formatPhone(body.telefone) : null, body.whatsapp ? formatPhone(body.whatsapp) : null, body.email || null, body.contato || null,
      body.cep || null, body.logradouro || null, body.numero || null, body.complemento || null,
      body.bairro || null, body.cidade || null, body.uf || null, body.tipo || null,
      body.observacoes || null, body.ativo !== false, id
    ]
  );
  return Response.json({ ok: true });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureHomologacaoCadastrosSchema();
  const { id } = await context.params;
  const linked = await db.query(
    `SELECT
      (SELECT count(*) FROM movimentacoes_estoque WHERE fornecedor_id=$1) +
      (SELECT count(*) FROM contas_pagar WHERE fornecedor_id=$1) +
      (SELECT count(*) FROM xml_compras WHERE fornecedor_id=$1) AS total`,
    [id]
  );
  if (Number(linked.rows[0].total) > 0) {
    return Response.json({ ok: false, erro: "Este fornecedor possui movimentações vinculadas e não pode ser excluído." }, { status: 409 });
  }
  await db.query("DELETE FROM fornecedores WHERE id=$1", [id]);
  return Response.json({ ok: true });
}