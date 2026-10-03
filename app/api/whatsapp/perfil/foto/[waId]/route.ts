import { getSession } from "@/lib/auth";
import { getWhatsappProfilePhoto } from "@/lib/whatsapp-profile-local";

export async function GET(_request:Request,context:{params:Promise<{waId:string}>}){
  const session=await getSession();
  if(!session)return new Response("Não autorizado.",{status:401});

  const {waId}=await context.params;
  const foto=await getWhatsappProfilePhoto(waId);
  if(!foto)return new Response(null,{status:404});

  return new Response(foto.body,{status:200,headers:{
    "Content-Type":foto.contentType,
    "Cache-Control":"private, max-age=21600"
  }});
}
