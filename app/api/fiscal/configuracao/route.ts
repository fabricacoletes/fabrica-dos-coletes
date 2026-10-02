import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFiscalSchema } from "@/lib/ensure-fiscal-schema";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFiscalSchema();

  const result = await db.query(
    `SELECT provedor, ambiente, conectado, atualizado_em
       FROM fiscal_configuracao
      WHERE id=1`
  );

  return Response.json(result.rows[0] ?? {
    provedor:"GENERIC",
    ambiente:"HOMOLOGACAO",
    conectado:false,
  });
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFiscalSchema();

  const body = await request.json().catch(()=>null);
  const provedor = String(body?.provedor ?? "GENERIC").toUpperCase();
  const ambiente = String(body?.ambiente ?? "HOMOLOGACAO").toUpperCase();

  if (!["HOMOLOGACAO","PRODUCAO"].includes(ambiente)) {
    return Response.json({ ok:false, erro:"Ambiente fiscal inválido." }, { status:400 });
  }

  await db.query(
    `UPDATE fiscal_configuracao
        SET provedor=$1, ambiente=$2, conectado=$3, atualizado_por=$4, atualizado_em=now()
      WHERE id=1`,
    [provedor, ambiente, Boolean(body?.conectado), session.userId]
  );

  return Response.json({ ok:true });
}
