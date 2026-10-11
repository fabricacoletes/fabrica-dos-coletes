import {db} from "@/lib/db";
import {getSession} from "@/lib/auth";
import {controlarIaConversa} from "@/lib/whatsapp-conversation-control";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const {id}=await context.params;const body=await request.json().catch(()=>null);
 if(!/^[0-9a-f-]{36}$/i.test(id)||typeof body?.ativo!=="boolean")return Response.json({ok:false,erro:"Conversa e estado válidos são obrigatórios."},{status:400});
 try{
 const result=await controlarIaConversa(id,body.ativo);
 if(body.ativo===false&&process.env.HOMOLOGACAO_ISOLADA==="SIM"&&process.env.RAILWAY_PROJECT_ID==="0576e009-73a6-4963-8890-5be4b3d86885"&&process.env.RAILWAY_ENVIRONMENT_ID==="f7b83f65-2649-4cec-b65e-c22f9979fb47"&&process.env.RAILWAY_SERVICE_ID==="36d533d8-792e-40ad-87f0-d8e4810624e6"){
 const own=await db.query("SELECT t.id FROM whatsapp_threads t CROSS JOIN whatsapp_configuracao c WHERE t.id=$1 AND t.wa_id=$2 AND c.id=1 AND c.automacao_ativa=false AND c.fluxo_ia_ativo=false AND c.followups_ativos=false",[id,"HOMOLOG-UI62-"+session.userId+"-A"]);
 if(own.rowCount)await new Promise(r=>setTimeout(r,5000));
 }
 return Response.json(result);
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,300)},{status:409});}
}
