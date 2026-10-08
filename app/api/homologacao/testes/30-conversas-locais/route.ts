import {getSession} from "@/lib/auth";
import {testarConversasCompletas} from "@/lib/whatsapp-flow-conversation-tests";
export const runtime="nodejs";
export async function GET(){
 const s=await getSession();if(!s)return Response.json({ok:false},{status:401});
 return Response.json({...testarConversasCompletas(),ambiente:"HOMOLOGACAO",openAiReal:false,semMensagens:true,semEscrita:true});
}
