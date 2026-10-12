import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureCompanySchema } from "@/lib/ensure-company-schema";
import {validateCompanyInput} from "@/lib/company-input";
import {updateCompany} from "@/lib/company-write";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  try{
   await ensureCompanySchema();
   const result = await db.query("SELECT e.*,md5(to_jsonb(e)::text) AS versao FROM empresa_configuracao e WHERE id=1");
   return Response.json(result.rows[0] ?? {});
  }catch{return Response.json({ok:false,erro:"Não foi possível carregar os dados da empresa. Tente novamente."},{status:503})}
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  let body;
  try{body=validateCompanyInput(await request.json().catch(()=>null))}
  catch(e){return Response.json({ok:false,erro:(e as Error).message},{status:400})}
  const version=body.versao;
  if(typeof version!=="string"||!/^[a-f0-9]{32}$/.test(version))return Response.json({ok:false,erro:"Recarregue os dados da empresa antes de salvar."},{status:400});
  let client;
  try{
   await ensureCompanySchema();
   client=await db.connect();
   await client.query("BEGIN");
   await client.query("SET LOCAL lock_timeout='3s'");
   await client.query("SET LOCAL statement_timeout='10s'");
   if(!await updateCompany(client,body,session.userId,version)){
    const exists=Boolean((await client.query("SELECT id FROM empresa_configuracao WHERE id=1")).rowCount);
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:exists?"Os dados da empresa foram alterados por outro operador. Recarregue antes de salvar.":"Dados da empresa não encontrados."},{status:exists?409:404});
   }
   await client.query("COMMIT");
   return Response.json({ ok:true });
  }catch{
   if(client){try{await client.query("ROLLBACK")}catch{client.release(true);client=undefined}}
   return Response.json({ok:false,erro:"Não foi possível salvar os dados da empresa. Recarregue para conferir os dados antes de tentar novamente."},{status:503});
  }finally{client?.release()}
}
