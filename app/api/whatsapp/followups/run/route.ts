import { executarFollowupsWhatsapp } from "@/lib/whatsapp-followups";

function autorizado(request:Request){
  const host=String(request.headers.get("host")||"").toLowerCase();
  const local=(host.startsWith("127.0.0.1:")||host.startsWith("localhost:")) &&
    request.headers.get("x-internal-followup")==="web-scheduler";
  if(local)return true;

  const esperado=process.env.WHATSAPP_FOLLOWUP_TOKEN;
  if(!esperado)return false;
  return request.headers.get("authorization")==="Bearer "+esperado;
}

export async function POST(request:Request){
  if(!autorizado(request))return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const r=await executarFollowupsWhatsapp();
  return Response.json(r,{status:r.ok?200:500});
}
