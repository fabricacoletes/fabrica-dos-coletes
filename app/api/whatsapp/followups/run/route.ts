import { createHash } from "node:crypto";
import { executarFollowupsWhatsapp } from "@/lib/whatsapp-followups";

function fingerprint(v:string|null|undefined){
  if(!v)return null;
  return createHash("sha256").update(v).digest("hex").slice(0,12);
}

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
  if(!autorizado(request)){
    const esperado=process.env.WHATSAPP_FOLLOWUP_TOKEN||null;
    const auth=request.headers.get("authorization");
    const recebido=auth?.startsWith("Bearer ")?auth.slice(7):auth;
    return Response.json({
      ok:false,
      erro:"Não autorizado.",
      diagnostico:{
        host:request.headers.get("host"),
        interno:request.headers.get("x-internal-followup")==="profile-worker",
        esperado:fingerprint(esperado),
        recebido:fingerprint(recebido)
      }
    },{status:401});
  }
  const r=await executarFollowupsWhatsapp();
  return Response.json(r,{status:r.ok?200:500});
}
