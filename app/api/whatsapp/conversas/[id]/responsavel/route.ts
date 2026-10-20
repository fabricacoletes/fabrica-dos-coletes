import {getSession} from "@/lib/auth";
import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
import {ensureWhatsappOwnershipSchema,alterarResponsavelConversa} from "@/lib/whatsapp-ownership";
export const runtime="nodejs";
export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const body=await request.json().catch(()=>({}));
 try{
  await ensureWhatsappInboxSchema();await ensureWhatsappOwnershipSchema();
  const {id}=await context.params;
  return Response.json(await alterarResponsavelConversa({threadId:id,usuarioId:session.userId,
   acao:body.acao,versao:body.versao,destino:body.responsavel_id}));
 }catch(e:any){return Response.json({ok:false,erro:e?.message||"Falha ao alterar responsável."},{status:e?.status||500});}
}
