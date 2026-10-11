import {createManualAccount} from "@/lib/manual-account-create";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET() {
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();

  const [contas, fornecedores] = await Promise.all([
    db.query(`
      SELECT
        cp.id, cp.descricao, cp.valor, COALESCE(cp.valor_pago,0) AS valor_pago,
        GREATEST(cp.valor - COALESCE(cp.valor_pago,0),0) AS saldo,
        to_char(cp.vencimento,'YYYY-MM-DD') AS vencimento, cp.status, cp.observacoes, cp.criado_em,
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
    usuarioId:session.userId,
    contas:contas.rows,
    fornecedores:fornecedores.rows,
  });
}

export async function POST(request: Request) {
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureFinanceSchema();
  return createManualAccount("pagar",await request.json().catch(()=>null),session.userId);
}
