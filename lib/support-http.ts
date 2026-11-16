import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {ensureSupportSchema,operadorSuporte} from "@/lib/support-schema";
import {UUID} from "@/lib/support-rules";
import {erroSuporte} from "@/lib/support-service";
export async function sessaoSuporte(){const s=await getSession();if(!s)throw erroSuporte("Sessão expirada. Entre novamente.",401);return s;}
export async function chamadoPermitido(id:string,s:{userId:string;usuario:string}){
 if(!UUID.test(id))throw erroSuporte("Chamado não encontrado.",404);
 await ensureSupportSchema();
 const p=(await db.query("SELECT * FROM suporte_chamados WHERE id=$1",[id])).rows[0];
 if(!p||p.autor_id!==s.userId&&!operadorSuporte(s))throw erroSuporte("Chamado não encontrado.",404);
 return p;
}
export function respostaErroSuporte(e:any){const status=Number(e?.status)||500;return Response.json({ok:false,erro:status>=500?"Não foi possível concluir. Seu relato pode estar salvo; confira a lista antes de reenviar.":e.message},{status});}
export function limitarCorpoSuporte(r:Request){if(Number(r.headers.get("content-length")||0)>17*1024*1024)throw erroSuporte("Envie até 3 prints de 5 MB.",413);}

