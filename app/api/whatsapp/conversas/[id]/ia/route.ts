import {getSession} from "@/lib/auth";
import {controlarIaConversa} from "@/lib/whatsapp-conversation-control";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const {id}=await context.params;const body=await request.json().catch(()=>null);
 if(!/^[0-9a-f-]{36}$/i.test(id)||typeof body?.ativo!=="boolean")return Response.json({ok:false,erro:"Conversa e estado válidos são obrigatórios."},{status:400});
 try{return Response.json(await controlarIaConversa(id,body.ativo));}catch(e){return Response.json({ok:false,erro:String(e).slice(0,300)},{status:409});}
}
