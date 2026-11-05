import {after} from "next/server";
import {archiveLocalBatch,storageConfigured} from "@/lib/private-file-storage";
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
  if(storageConfigured())after(async()=>{try{const r=await archiveLocalBatch(100,20*1024*1024);console.log("[storage-maintenance]",JSON.stringify(r));}catch{console.warn("[storage-maintenance] processamento adiado; arquivos locais preservados");}});
  const r=await executarFollowupsWhatsapp();
  return Response.json(r,{status:r.ok?200:500});
}
