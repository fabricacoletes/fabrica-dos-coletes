import { db } from "@/lib/db";
import { camposProduto } from "@/lib/produto-campos";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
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

  let campos:Record<string,unknown>;
  try{campos=await camposProduto(body,codigo,nome)}catch(error:any){return Response.json({ok:false,erro:error.message},{status:400})}
  const nomes=Object.keys(campos);
  const result=await db.query(
    `UPDATE produtos SET ${nomes.map((nome,i)=>nome+"=$"+(i+1)).join(",")},atualizado_em=now() WHERE id=$${nomes.length+1} RETURNING id`,
    [...Object.values(campos),id]
  );
  if(!result.rowCount)return Response.json({ok:false,erro:"Produto não encontrado."},{status:404});

  return Response.json({ ok: true });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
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
