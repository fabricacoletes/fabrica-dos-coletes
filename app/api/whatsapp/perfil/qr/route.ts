import { getSession } from "@/lib/auth";

export async function GET(){
  const session=await getSession();
  if(!session)return new Response("Não autorizado.",{status:401});

  const base=process.env.WHATSAPP_PROFILE_SERVICE_URL;
  if(!base)return new Response("Serviço não configurado.",{status:503});

  try{
    const r=await fetch(base.replace(/\/$/,"")+"/qr",{cache:"no-store"});
    if(!r.ok)return new Response(await r.text(),{status:r.status,headers:{"Content-Type":r.headers.get("content-type")||"text/plain"}});
    const body=await r.arrayBuffer();
    return new Response(body,{status:200,headers:{
      "Content-Type":r.headers.get("content-type")||"image/png",
      "Cache-Control":"no-store"
    }});
  }catch{
    return new Response("Serviço de fotos indisponível.",{status:503});
  }
}
