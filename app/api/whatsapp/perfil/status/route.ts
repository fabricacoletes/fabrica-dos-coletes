import { getSession } from "@/lib/auth";
import { getWhatsappProfileStatus } from "@/lib/whatsapp-profile-local";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  try{
    return Response.json(await getWhatsappProfileStatus());
  }catch(error:any){
    return Response.json({ok:false,ready:false,state:"ERRO",erro:String(error?.message??error)},{status:503});
  }
}
