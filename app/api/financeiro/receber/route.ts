import { financeAccountValue } from "@/lib/finance-account-value";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET() {
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();

  const [vendas, manuais, clientes] = await Promise.all([
    db.query(`
      SELECT
        'VENDA'::text AS origem,
        p.id::text AS id,
        p.numero AS processo_numero,
        c.nome AS cliente_nome,
        p.valor_total AS valor,
        p.valor_pago,
        GREATEST(p.valor_total - COALESCE(p.valor_pago,0),0) AS saldo,
        p.data_prevista_entrega AS vencimento,
        p.status_financeiro AS status,
        p.data_fechamento AS criado_em,
        p.observacoes
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      WHERE p.fase='VENDA' AND p.ativo=true AND p.status <> 'CANCELADA'
    `),
    db.query(`
      SELECT
        'MANUAL'::text AS origem,
        cr.id::text AS id,
        NULL::bigint AS processo_numero,
        COALESCE(c.nome, cr.cliente_nome_manual) AS cliente_nome,
        cr.valor,
        COALESCE(cr.valor_pago,0) AS valor_pago,
        GREATEST(cr.valor - COALESCE(cr.valor_pago,0),0) AS saldo,
        cr.vencimento,
        cr.status,
        cr.criado_em,
        cr.observacoes
      FROM contas_receber cr
      LEFT JOIN clientes c ON c.id=cr.cliente_id
      WHERE COALESCE(cr.origem,'MANUAL')='MANUAL'
    `),
    db.query("SELECT id, nome FROM clientes WHERE ativo=true ORDER BY nome")
  ]);

  const contas = [...vendas.rows, ...manuais.rows].sort((a:any,b:any) => {
    const da = a.vencimento ? new Date(a.vencimento).getTime() : Number.MAX_SAFE_INTEGER;
    const dbb = b.vencimento ? new Date(b.vencimento).getTime() : Number.MAX_SAFE_INTEGER;
    return da - dbb;
  });

  return Response.json({ usuarioId:session.userId, contas, clientes:clientes.rows });
}

export async function POST(request: Request) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();

  const body = await request.json().catch(() => null);
  const descricao = String(body?.descricao ?? "").trim();
  const valor = financeAccountValue(body?.valor);

  if (!descricao || valor === null) {
    return Response.json({ ok:false, erro:"Informe uma descrição e um valor positivo com no máximo duas casas decimais." }, { status:400 });
  }

  if (!body?.cliente_id && !String(body?.cliente_nome_manual ?? "").trim()) {
    return Response.json({ ok:false, erro:"Informe o cliente." }, { status:400 });
  }

  const result = await db.query(
    `INSERT INTO contas_receber
      (processo_id, cliente_id, descricao, valor, vencimento, status, origem,
       valor_pago, observacoes, cliente_nome_manual)
     VALUES (NULL,$1,$2,$3,$4,'PENDENTE','MANUAL',0,$5,$6)
     RETURNING id`,
    [
      body.cliente_id || null,
      descricao,
      valor,
      body.vencimento || null,
      body.observacoes || null,
      body.cliente_id ? null : String(body.cliente_nome_manual ?? "").trim(),
    ]
  );

  return Response.json({ ok:true, id:result.rows[0].id }, { status:201 });
}

