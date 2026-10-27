export const runtime="nodejs";

import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { managePayment, PaymentManagementError } from "@/lib/payment-management";

type Context={params:Promise<{id:string;pagamentoId:string}>};
async function handle(request:Request, context:Context, operation:"EDITAR"|"EXCLUIR"){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const {id,pagamentoId}=await context.params;
  const body=await request.json().catch(()=>null);
  if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,erro:"Dados inválidos."},{status:400});
  try{
    return Response.json(await managePayment(db,session,id,pagamentoId,body,operation));
  }catch(error){
    if(error instanceof PaymentManagementError)return Response.json({ok:false,erro:error.message,resultado_incerto:error.resultadoIncerto},{status:error.status});
    return Response.json({ok:false,erro:"Não foi possível alterar o pagamento."},{status:500});
  }
}
export async function PATCH(request:Request, context:Context){return handle(request,context,"EDITAR");}
export async function DELETE(request:Request, context:Context){return handle(request,context,"EXCLUIR");}
