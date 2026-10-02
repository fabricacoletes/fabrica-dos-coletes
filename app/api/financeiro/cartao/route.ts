import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFinanceSchema();

  const [pendentes, repasses] = await Promise.all([
    db.query(`
      SELECT
        p.id, p.numero, p.valor_total, p.parcelas_cartao, p.data_fechamento,
        c.nome AS cliente_nome,
        COALESCE(SUM(rc.valor),0) AS repassado,
        GREATEST(p.valor_total-COALESCE(SUM(rc.valor),0),0) AS saldo_repasse
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN repasses_cartao rc ON rc.processo_id=p.id
      WHERE p.fase='VENDA'
        AND p.ativo=true
        AND p.status <> 'CANCELADA'
        AND p.forma_pagamento='CARTAO'
      GROUP BY p.id, c.nome
      HAVING GREATEST(p.valor_total-COALESCE(SUM(rc.valor),0),0) > 0
      ORDER BY p.numero DESC
    `),
    db.query(`
      SELECT
        rc.id, rc.processo_id, rc.valor, rc.data_repasse, rc.observacao, rc.criado_em,
        p.numero AS processo_numero, c.nome AS cliente_nome, v.nome AS registrado_por_nome
      FROM repasses_cartao rc
      LEFT JOIN processos p ON p.id=rc.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=rc.registrado_por
      ORDER BY rc.data_repasse DESC, rc.criado_em DESC
      LIMIT 200
    `)
  ]);

  return Response.json({ pendentes:pendentes.rows, repasses:repasses.rows });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFinanceSchema();

  const body = await request.json().catch(()=>null);
  const processoId = String(body?.processo_id ?? "");
  const valor = Number(body?.valor);
  const dataRepasse = String(body?.data_repasse ?? "");

  if (!processoId || !Number.isFinite(valor) || valor <= 0 || !dataRepasse) {
    return Response.json({ ok:false, erro:"Pedido, valor e data do repasse são obrigatórios." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const processo = await client.query(
      `SELECT id, valor_total
         FROM processos
        WHERE id=$1 AND fase='VENDA' AND forma_pagamento='CARTAO'
        FOR UPDATE`,
      [processoId]
    );

    if (!processo.rowCount) throw new Error("Venda no cartão não encontrada.");

    const soma = await client.query(
      "SELECT COALESCE(SUM(valor),0) AS total FROM repasses_cartao WHERE processo_id=$1",
      [processoId]
    );

    const total = Number(processo.rows[0].valor_total ?? 0);
    const repassado = Number(soma.rows[0].total ?? 0);
    const saldo = Math.max(0,total-repassado);

    if (valor > saldo + 0.005) {
      throw new Error("O valor do repasse é maior que o saldo ainda não recebido da operadora.");
    }

    await client.query(
      `INSERT INTO repasses_cartao
        (processo_id, valor, data_repasse, observacao, registrado_por)
       VALUES ($1,$2,$3,$4,$5)`,
      [processoId,valor,dataRepasse,body.observacao || null,session.userId]
    );

    await client.query("COMMIT");

    return Response.json({
      ok:true,
      repassado:repassado+valor,
      saldo:Math.max(0,total-repassado-valor)
    });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível registrar o repasse." }, { status:400 });
  } finally {
    client.release();
  }
}
