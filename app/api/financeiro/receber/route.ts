import {createManualAccount} from "@/lib/manual-account-create";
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
        to_char(p.data_prevista_entrega,'YYYY-MM-DD') AS vencimento,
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
        to_char(cr.vencimento,'YYYY-MM-DD') AS vencimento,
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
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();
  return createManualAccount("receber",await request.json().catch(()=>null),session.userId);
}
