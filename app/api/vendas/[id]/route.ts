import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) {
    return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const vendedorId = body?.vendedor_id ? String(body.vendedor_id) : null;

  if (vendedorId) {
    const vendedor = await db.query(
      "SELECT id FROM vendedores WHERE id=$1 AND ativo=true LIMIT 1",
      [vendedorId]
    );
    if (!vendedor.rowCount) {
      return Response.json({ ok:false, erro:"Vendedor inválido ou inativo." }, { status:400 });
    }
  }

  const atual = await db.query(
    "SELECT vendedor_id, numero FROM processos WHERE id=$1 AND fase='VENDA' AND ativo=true LIMIT 1",
    [id]
  );
  if (!atual.rowCount) {
    return Response.json({ ok:false, erro:"Venda não encontrada." }, { status:404 });
  }

  await db.query(
    "UPDATE processos SET vendedor_id=$1, atualizado_em=now() WHERE id=$2",
    [vendedorId, id]
  );

  await db.query(
    `INSERT INTO processo_historico
      (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
     VALUES ($1,'VENDEDOR',$2,$3,$4,$5)`,
    [
      id,
      "Vendedor responsável alterado na página de vendas",
      session.userId,
      { vendedor_id: atual.rows[0].vendedor_id },
      { vendedor_id: vendedorId }
    ]
  );

  return Response.json({ ok:true, vendedor_id:vendedorId });
}
