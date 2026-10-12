import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureCompanySchema } from "@/lib/ensure-company-schema";
import {validateCompanyInput} from "@/lib/company-input";
import {updateCompany} from "@/lib/company-write";
import {companyFixtureTarget,companyQueryTarget} from "@/lib/homolog-company-ui";

export async function GET(request:Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  try{
   const target=await companyFixtureTarget(request,session.userId);
   if(target.error)return Response.json({ok:false,erro:target.error.message},{status:target.error.status});
   await ensureCompanySchema();
   const result = await companyQueryTarget(db,target.table).query("SELECT e.*,md5(to_jsonb(e)::text) AS versao FROM empresa_configuracao e WHERE id=1");
   return Response.json({...result.rows[0],ficticio:Boolean(target.table)});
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
   const target=await companyFixtureTarget(request,session.userId);
   if(target.error)return Response.json({ok:false,erro:target.error.message},{status:target.error.status});
   await ensureCompanySchema();
   client=await db.connect();
   await client.query("BEGIN");
   await client.query("SET LOCAL lock_timeout='3s'");
   await client.query("SET LOCAL statement_timeout='10s'");
   const queryable=companyQueryTarget(client,target.table);
   if(!await updateCompany(queryable,body,session.userId,version)){
    const exists=Boolean((await queryable.query("SELECT id FROM empresa_configuracao WHERE id=1")).rowCount);
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:exists?"Os dados da empresa foram alterados por outro operador. Recarregue antes de salvar.":"Dados da empresa não encontrados."},{status:exists?409:404});
   }
   if(target.table&&(await client.query("UPDATE public.homolog_empresa_ui118 SET gravacoes=gravacoes+1 WHERE usuario_id=$1 AND tabela=$2",[session.userId,target.table])).rowCount!==1)throw Error("Contexto fictício removido durante a gravação.");
   await client.query("COMMIT");
   return Response.json({ ok:true });
  }catch{
   if(client){try{await client.query("ROLLBACK")}catch{client.release(true);client=undefined}}
   return Response.json({ok:false,erro:"Não foi possível salvar os dados da empresa. Recarregue para conferir os dados antes de tentar novamente."},{status:503});
  }finally{client?.release()}
}
