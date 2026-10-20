import { getSession } from "@/lib/auth";
import { getWhatsappProfileStatus, getWhatsappProfileDebug } from "@/lib/whatsapp-profile-local";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 try{
  const status=await getWhatsappProfileStatus();
  const detail=await getWhatsappProfileDebug();
  return Response.json({
   ok:Boolean(status?.ok),
   state:status?.state??null,
   ready:Boolean(status?.ready),
   restoring:Boolean(status?.restoring),
   savedSession:Boolean(status?.savedSession),
   needsPairing:Boolean(status?.needsPairing),
   hasQr:Boolean(status?.hasQr),
   worker:{state:detail?.state??null,hasPage:Boolean(detail?.hasPage),
     activePhotoLookups:Number(detail?.activePhotoLookups??0),
     pendingCount:Array.isArray(detail?.pending)?detail.pending.length:0,
     domInboxReady:Boolean(detail?.domInboxReady),
     syncAgeSeconds:Number(detail?.syncAgeSeconds??0),
     pageTimeout:Boolean(detail?.dom?.timeout),
     pageError:Boolean(detail?.dom?.error)},
   note:"Somente leitura, sem QR, telefones, mensagens ou endereços privados."
  },{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e)},{status:503});}
}
