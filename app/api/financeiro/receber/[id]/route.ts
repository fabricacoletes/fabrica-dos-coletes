import {getSession} from "@/lib/auth";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {mutateManualAccount} from "@/lib/manual-account-mutation";
export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 await ensureFinanceSchema();const {id}=await context.params;
 return mutateManualAccount("receber",id,"PUT",await request.json().catch(()=>null));
}
export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 await ensureFinanceSchema();const {id}=await context.params;
 return mutateManualAccount("receber",id,"DELETE");
}
