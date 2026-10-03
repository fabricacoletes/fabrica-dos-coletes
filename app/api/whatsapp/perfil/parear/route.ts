import { getSession } from "@/lib/auth";
import { requestWhatsappPairingCode, resetWhatsappProfileSession } from "@/lib/whatsapp-profile-local";

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const body=await request.json().catch(()=>({}));
  const numero=String(body.numero??"").replace(/\D/g,"");
  if(!numero)return Response.json({ok:false,erro:"Informe o número do WhatsApp com DDI e DDD."},{status:400});

  try{
    const r=await requestWhatsappPairingCode(numero);
    return Response.json({ok:true,...r});
  }catch(error:any){
    return Response.json({ok:false,erro:String(error?.message??error)},{status:400});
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
