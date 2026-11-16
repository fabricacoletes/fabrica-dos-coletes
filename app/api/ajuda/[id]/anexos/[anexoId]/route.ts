import {db} from "@/lib/db";
import {readStoredFile} from "@/lib/private-file-storage";
import {sessaoSuporte,chamadoPermitido,respostaErroSuporte} from "@/lib/support-http";
import {UUID} from "@/lib/support-rules";
import {erroSuporte} from "@/lib/support-service";
export const runtime="nodejs";
export async function GET(_r:Request,ctx:{params:Promise<{id:string;anexoId:string}>}){try{
 const s=await sessaoSuporte(),{id,anexoId}=await ctx.params;await chamadoPermitido(id,s);
 if(!UUID.test(anexoId))throw erroSuporte("Print não encontrado.",404);
 const a=(await db.query("SELECT mime,caminho FROM suporte_anexos WHERE id=$1 AND chamado_id=$2",[anexoId,id])).rows[0];
 if(!a)throw erroSuporte("Print não encontrado.",404);
 return new Response(await readStoredFile(a.caminho),{headers:{"Content-Type":a.mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}});
 }catch(e){return respostaErroSuporte(e);}}

