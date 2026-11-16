import {db} from "@/lib/db";
import {executorSuporteAutorizado} from "@/lib/support-executor-auth";
import {readStoredFile} from "@/lib/private-file-storage";
import {UUID} from "@/lib/support-rules";
export const runtime="nodejs";
export async function GET(r:Request,ctx:{params:Promise<{anexoId:string}>}){
 if(!executorSuporteAutorizado(r))return Response.json({ok:false},{status:401});
 const {anexoId}=await ctx.params,u=new URL(r.url),id=u.searchParams.get("chamado")||"",lease=r.headers.get("x-support-lease")||"";
 if(![anexoId,id,lease].every(v=>UUID.test(v)))return Response.json({ok:false},{status:404});
 const a=(await db.query("SELECT a.caminho,a.mime FROM suporte_anexos a JOIN suporte_chamados p ON p.id=a.chamado_id WHERE a.id=$1 AND p.id=$2 AND p.lease_token=$3 AND p.lease_ate>now()",[anexoId,id,lease])).rows[0];
 if(!a)return Response.json({ok:false},{status:404});
 try{return new Response(await readStoredFile(a.caminho),{headers:{"Content-Type":a.mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});}catch{return Response.json({ok:false},{status:404});}
}

