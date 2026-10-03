import { getSession } from "@/lib/auth";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const base=process.env.WHATSAPP_PROFILE_SERVICE_URL;
  if(!base)return Response.json({ok:false,ready:false,state:"NAO_CONFIGURADO",erro:"Serviço de fotos não configurado."});

  try{
    const r=await fetch(base.replace(/\/$/,"")+"/status",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    return Response.json(d,{status:r.status});
  }catch(error:any){
    return Response.json({ok:false,ready:false,state:"INDISPONIVEL",erro:String(error?.message??error)},{status:503});
  }
}
