import {validarComprovante, type ComprovanteValidado} from "@/lib/payment-receipt";
export const runtime="nodejs";

import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { managePayment, PaymentManagementError } from "@/lib/payment-management";

type Context={params:Promise<{id:string;pagamentoId:string}>};
async function handle(request:Request, context:Context, operation:"EDITAR"|"EXCLUIR"){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const {id,pagamentoId}=await context.params;
  let body:any=null, comprovante:ComprovanteValidado|undefined;
  try{
    if(request.headers.get("content-type")?.includes("multipart/form-data")){
      const form=await request.formData();body=JSON.parse(String(form.get("dados")||"null"));
      const arquivo=form.get("comprovante");
      if(arquivo instanceof File&&arquivo.size>0)comprovante=await validarComprovante(arquivo);
    }else body=await request.json();
  }catch(error:any){return Response.json({ok:false,erro:error?.message||"Dados inválidos."},{status:400});}
  if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,erro:"Dados inválidos."},{status:400});
  try{
    return Response.json(await managePayment(db,session,id,pagamentoId,body,operation,comprovante));
  }catch(error){
    if(error instanceof PaymentManagementError)return Response.json({ok:false,erro:error.message,resultado_incerto:error.resultadoIncerto},{status:error.status});
    return Response.json({ok:false,erro:"Não foi possível alterar o pagamento."},{status:500});
  }
}
export async function PATCH(request:Request, context:Context){return handle(request,context,"EDITAR");}
export async function DELETE(request:Request, context:Context){return handle(request,context,"EXCLUIR");}
