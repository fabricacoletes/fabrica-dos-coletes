import { getSession } from "@/lib/auth";
import { prepareWhatsappProfileQr, resetWhatsappProfileSession } from "@/lib/whatsapp-profile-local";

export async function POST(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  try{
    const result=await prepareWhatsappProfileQr();
    if(!result.ok){
      return Response.json({ok:false,erro:result.error||"Não foi possível abrir o What's App Web."},{status:503});
    }
    return Response.json({ok:true,...result});
  }catch(error:any){
    return Response.json({ok:false,erro:String(error?.message??error)},{status:503});
  }
}

export async function DELETE(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  try{
    await resetWhatsappProfileSession();
    return Response.json({ok:true});
  }catch(error:any){
    return Response.json({ok:false,erro:String(error?.message??error)},{status:500});
  }
}
