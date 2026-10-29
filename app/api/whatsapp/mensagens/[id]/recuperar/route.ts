import {getSession} from '@/lib/auth';
import {recuperarConteudoMensagem} from '@/lib/whatsapp-message-recovery';
export const runtime='nodejs';
export async function POST(_request:Request,context:{params:Promise<{id:string}>}){
 if(!await getSession())return Response.json({ok:false,erro:'Não autorizado.'},{status:401});
 return recuperarConteudoMensagem((await context.params).id);
}
