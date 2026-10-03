import { getSession } from "@/lib/auth";

export async function GET(_request:Request,context:{params:Promise<{waId:string}>}){
  const session=await getSession();
  if(!session)return new Response("Não autorizado.",{status:401});

  const base=process.env.WHATSAPP_PROFILE_SERVICE_URL;
  if(!base)return new Response("Serviço não configurado.",{status:503});

  const {waId}=await context.params;
  try{
    const r=await fetch(base.replace(/\/$/,"")+"/photo/"+encodeURIComponent(waId),{cache:"no-store"});
    if(!r.ok)return new Response(null,{status:r.status});
    const body=await r.arrayBuffer();
    return new Response(body,{status:200,headers:{
      "Content-Type":r.headers.get("content-type")||"image/jpeg",
      "Cache-Control":"private, max-age=21600"
    }});
  }catch{
    return new Response(null,{status:503});
  }
}
