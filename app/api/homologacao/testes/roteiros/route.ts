import {getSession} from "@/lib/auth";
import {cenarios} from "@/lib/homologacao-roteiros-ia";
export const runtime="nodejs";
export async function GET(){
 const session=await getSession();if(!session)return Response.json({ok:false},{status:401});
 return Response.json({ok:true,total:cenarios.length,roteiros:cenarios.map((c,i)=>({numero:i+1,nome:c.nome,expectativas:c.esperado})),
  execucaoOpenAiDisponivel:false,motivo:"OPENAI_API_KEY independente da homologação ainda não está configurada."});
}
