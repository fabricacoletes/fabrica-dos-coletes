import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureCompanySchema } from "@/lib/ensure-company-schema";
import { formatPhone } from "@/lib/phone";
import {validateCompanyInput} from "@/lib/company-input";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureCompanySchema();

  const result = await db.query("SELECT * FROM empresa_configuracao WHERE id=1");
  return Response.json(result.rows[0] ?? {});
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  let body;
  try{body=validateCompanyInput(await request.json().catch(()=>null))}
  catch(e){return Response.json({ok:false,erro:(e as Error).message},{status:400})}
  await ensureCompanySchema();

  await db.query(
    `UPDATE empresa_configuracao SET
      razao_social=$1, nome_fantasia=$2, cnpj=$3, cep=$4, logradouro=$5,
      numero=$6, complemento=$7, bairro=$8, cidade=$9, uf=$10,
      whatsapp=$11, email=$12, atualizado_por=$13, atualizado_em=now()
      WHERE id=1`,
    [
      body?.razao_social || null,
      body?.nome_fantasia || null,
      body?.cnpj || null,
      body?.cep || null,
      body?.logradouro || null,
      body?.numero || null,
      body?.complemento || null,
      body?.bairro || null,
      body?.cidade || null,
      body?.uf || null,
      body?.whatsapp ? formatPhone(body.whatsapp) : null,
      body?.email || null,
      session.userId,
    ]
  );

  return Response.json({ ok:true });
}
