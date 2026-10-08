import { executarFollowupsWhatsapp } from "@/lib/whatsapp-followups";

function autorizado(request:Request){
  const host=String(request.headers.get("host")||"").toLowerCase();
  const interno=host.includes(".railway.internal") &&
    request.headers.get("x-internal-followup")==="profile-worker";
  if(interno)return true;

  const esperado=process.env.WHATSAPP_FOLLOWUP_TOKEN;
  if(!esperado)return false;
  return request.headers.get("authorization")==="Bearer "+esperado;
}

export async function POST(request:Request){
  if(!autorizado(request))return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const r=await executarFollowupsWhatsapp();
  return Response.json(r,{status:r.ok?200:500});
}
