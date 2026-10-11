import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;
  const body = await request.json().catch(() => null);

  const nome = String(body?.nome ?? "").trim();
  const codigo = String(body?.codigo ?? "").trim();

  if (!nome || !codigo) {
    return Response.json({ ok: false, erro: "Código e nome são obrigatórios." }, { status: 400 });
  }

  if (!/^[0-9]{4}$/.test(codigo)) {
    return Response.json({ ok: false, erro: "O código deve ter exatamente 4 números." }, { status: 400 });
  }

  const exists = await db.query(
    "SELECT 1 FROM produtos WHERE upper(codigo)=$1 AND id<>$2 LIMIT 1",
    [codigo, id]
  );

  if (exists.rowCount) {
    return Response.json({ ok: false, erro: "Este código de produto já está em uso." }, { status: 409 });
  }

  const preco = body.preco === "" || body.preco == null ? null : Number(body.preco);

  await db.query(
    `UPDATE produtos SET
      codigo=$1, nome=$2, tipo=$3, tecido=$4, publico=$5, manga=$6, tamanho=$7,
      preco=$8, unidade=$9, ncm=$10, cfop_padrao=$11, cst_csosn=$12,
      dados_fiscais=$13, ativo=$14, atualizado_em=now()
      WHERE id=$15`,
    [
      codigo,
      nome,
      body.tipo || null,
      body.tecido || null,
      body.publico || null,
      body.manga || null,
      body.tamanho || null,
      Number.isFinite(preco) ? preco : null,
      body.unidade || "UN",
      body.ncm || null,
      body.cfop_padrao || null,
      body.cst_csosn || null,
      body.dados_fiscais || {},
      body.ativo !== false,
      id,
    ]
  );

  return Response.json({ ok: true });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;

  const linked = await db.query(
    `SELECT
      (SELECT count(*) FROM processo_itens WHERE produto_id=$1) +
      (SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=$1) AS total`,
    [id]
  );

  if (Number(linked.rows[0].total) > 0) {
    return Response.json(
      { ok: false, erro: "Este produto possui processos ou movimentações vinculadas e não pode ser excluído." },
      { status: 409 }
    );
  }

  await db.query("DELETE FROM produtos WHERE id=$1", [id]);
  return Response.json({ ok: true });
}
