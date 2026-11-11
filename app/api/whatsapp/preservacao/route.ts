import {getSession} from "@/lib/auth";
import {diagnosticoPreservacaoWhatsapp,preservarMidiasWhatsapp} from "@/lib/whatsapp-preservation";
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
 if(!await getSession())return Response.json({ok:false},{status:401});
 return Response.json({ok:true,...await diagnosticoPreservacaoWhatsapp()},{headers:{'Cache-Control':'no-store'}});
}
export async function POST(){
 if(!await getSession())return Response.json({ok:false},{status:401});
 return Response.json({ok:true,...await preservarMidiasWhatsapp(20)},{headers:{'Cache-Control':'no-store'}});
}
