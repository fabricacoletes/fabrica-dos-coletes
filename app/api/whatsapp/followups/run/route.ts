import { executarFollowupsWhatsapp } from "@/lib/whatsapp-followups";

function autorizado(request:Request){
  const marcador=request.headers.get("x-internal-followup");
  const segredoInterno=request.headers.get("x-internal-followup-secret");
  const authSecret=process.env.AUTH_SECRET;

  if(
    marcador==="web-scheduler" &&
    Boolean(authSecret) &&
    segredoInterno===authSecret
  )return true;

  const esperado=process.env.WHATSAPP_FOLLOWUP_TOKEN;
  if(!esperado)return false;
  return request.headers.get("authorization")==="Bearer "+esperado;
}

export async function POST(request:Request){
  if(!autorizado(request))return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const r=await executarFollowupsWhatsapp();
  return Response.json(r,{status:r.ok?200:500});
}
