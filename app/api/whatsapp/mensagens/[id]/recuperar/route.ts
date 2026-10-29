import {getSession} from '@/lib/auth';
import {recuperarConteudoMensagem} from '@/lib/whatsapp-message-recovery';
export const runtime='nodejs';
export async function POST(_request:Request,context:{params:Promise<{id:string}>}){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:'Não autorizado.'},{status:401});
 const body=await _request.json().catch(()=>({}));
 return recuperarConteudoMensagem((await context.params).id,body.fonte==='CONFERENCIA_MANUAL_WHATSAPP_WEB'?{texto:body.texto,usuarioId:session.userId}:undefined);
}
