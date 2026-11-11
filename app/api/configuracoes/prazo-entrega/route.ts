import {db} from "@/lib/db";
import {getSession} from "@/lib/auth";
import {ensureCompanySchema} from "@/lib/ensure-company-schema";

export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 await ensureCompanySchema();
 const result=await db.query("SELECT prazo_entrega_dias_uteis FROM empresa_configuracao WHERE id=1");
 return Response.json({prazo_entrega_dias_uteis:result.rows[0]?.prazo_entrega_dias_uteis??10});
}

export async function PUT(request:Request){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const body=await request.json().catch(()=>null);
 const prazo=body?.prazo_entrega_dias_uteis;
 if(typeof prazo!=="number"||!Number.isInteger(prazo)||prazo<1||prazo>365)
  return Response.json({ok:false,erro:"Informe um número inteiro entre 1 e 365 dias úteis."},{status:400});
 await ensureCompanySchema();
 await db.query("UPDATE empresa_configuracao SET prazo_entrega_dias_uteis=$1, atualizado_por=$2, atualizado_em=now() WHERE id=1",[prazo,session.userId]);
 return Response.json({ok:true,prazo_entrega_dias_uteis:prazo});
}
