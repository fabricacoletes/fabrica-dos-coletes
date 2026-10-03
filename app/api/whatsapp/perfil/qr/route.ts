import { getSession } from "@/lib/auth";
import { getWhatsappProfileQr, getWhatsappProfileStatus } from "@/lib/whatsapp-profile-local";

export async function GET(){
  const session=await getSession();
  if(!session)return new Response("Não autorizado.",{status:401});

  try{
    const png=await getWhatsappProfileQr();
    if(!png){
      const status=await getWhatsappProfileStatus();
      return Response.json({ok:false,state:status.state,erro:status.ready?"WhatsApp já conectado.":"QR Code ainda não disponível."},{status:404});
    }
    return new Response(png,{status:200,headers:{"Content-Type":"image/png","Cache-Control":"no-store"}});
  }catch(error:any){
    return Response.json({ok:false,erro:String(error?.message??error)},{status:503});
  }
}
