import { getSession } from "@/lib/auth";
import { getWhatsappWebScreenshot } from "@/lib/whatsapp-profile-local";

export const dynamic="force-dynamic";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const image=await getWhatsappWebScreenshot();
  if(!image){
    return Response.json({ok:false,erro:"Tela do What's App Web ainda não disponível."},{status:503});
  }

  return new Response(image,{
    status:200,
    headers:{
      "Content-Type":"image/png",
      "Cache-Control":"no-store, no-cache, must-revalidate"
    }
  });
}
