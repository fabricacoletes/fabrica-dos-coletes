import { getSession } from "@/lib/auth";
import { getWhatsappProfileStatus } from "@/lib/whatsapp-profile-local";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  try{
    const status=await getWhatsappProfileStatus();
    console.log("[whatsapp-profile-status]",JSON.stringify({
      state:status?.state,
      ready:status?.ready,
      restoring:status?.restoring,
      savedSession:status?.savedSession,
      needsPairing:status?.needsPairing,
      hasQr:status?.hasQr,
      error:status?.error
    }));
    return Response.json(status);
  }catch(error:any){
    return Response.json({ok:false,ready:false,state:"ERRO",erro:String(error?.message??error)},{status:503});
  }
}
