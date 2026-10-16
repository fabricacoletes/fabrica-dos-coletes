import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  await ensureFinanceSchema();

  const [contas, fornecedores] = await Promise.all([
    db.query(`
      SELECT
        cp.id, cp.descricao, cp.valor, COALESCE(cp.valor_pago,0) AS valor_pago,
        GREATEST(cp.valor - COALESCE(cp.valor_pago,0),0) AS saldo,
        cp.vencimento, cp.status, cp.observacoes, cp.criado_em,
        f.id AS fornecedor_id, f.nome_razao_social AS fornecedor_nome
      FROM contas_pagar cp
      LEFT JOIN fornecedores f ON f.id=cp.fornecedor_id
      ORDER BY cp.vencimento NULLS LAST, cp.criado_em DESC
    `),
    db.query(`
      SELECT id, nome_razao_social
      FROM fornecedores
      WHERE ativo=true
      ORDER BY nome_razao_social
    `)
  ]);

  return Response.json({
    contas:contas.rows,
    fornecedores:fornecedores.rows,
    usuario_id:session.userId,
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  await ensureFinanceSchema();

  const body = await request.json().catch(() => null);
  const descricao = String(body?.descricao ?? "").trim();
  const valor = Number(body?.valor);

  if (!descricao || !Number.isFinite(valor) || valor <= 0) {
    return Response.json(
      { ok:false, erro:"Descrição e valor são obrigatórios." },
      { status:400 }
    );
  }

  const result = await db.query(
    `INSERT INTO contas_pagar
      (fornecedor_id, descricao, valor, vencimento, status, valor_pago, observacoes)
     VALUES ($1,$2,$3,$4,'PENDENTE',0,$5)
     RETURNING id`,
    [
      body.fornecedor_id || null,
      descricao,
      valor,
      body.vencimento || null,
      body.observacoes || null,
    ]
  );

  return Response.json({ ok:true, id:result.rows[0].id }, { status:201 });
}
