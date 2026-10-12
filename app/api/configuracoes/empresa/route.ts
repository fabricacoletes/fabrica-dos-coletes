import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureCompanySchema } from "@/lib/ensure-company-schema";
import {validateCompanyInput} from "@/lib/company-input";
import {updateCompany} from "@/lib/company-write";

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

  if(!await updateCompany(db,body,session.userId))return Response.json({ok:false,erro:"Dados da empresa não encontrados."},{status:404});
  return Response.json({ ok:true });
}
