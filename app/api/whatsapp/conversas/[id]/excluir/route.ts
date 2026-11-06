import {getSession} from '@/lib/auth';
import {prepararExclusaoConversa,excluirConversaConectada} from '@/lib/whatsapp-delete-conversation';

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  if(!await getSession())return Response.json({erro:'Não autorizado.'},{status:401});
  try{return Response.json(await prepararExclusaoConversa((await context.params).id));}
  catch(e:any){return Response.json({erro:e.message||'Não foi possível preparar a exclusão.'},{status:e.status||500});}
}
export async function DELETE(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({erro:'Não autorizado.'},{status:401});
  try{
    const body=await request.json();
    return Response.json(await excluirConversaConectada((await context.params).id,session.userId,body));
  }catch(e:any){return Response.json({erro:e.message||'Não foi possível excluir a conversa.'},{status:e.status||500});}
}
