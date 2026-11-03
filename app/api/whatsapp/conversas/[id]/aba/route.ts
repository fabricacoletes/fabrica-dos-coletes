import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

// Toda a equipe pode organizar a conversa, independentemente do responsável.
export async function PATCH(request:Request,context:{params:Promise<{id:string}>}){
  if(!await getSession())return Response.json({erro:"Não autorizado."},{status:401});
  const body=await request.json().catch(()=>null);
  if(!["ORCAMENTOS","ANDAMENTO"].includes(body?.aba_atendimento)){
    return Response.json({erro:"Selecione Orçamentos ou Andamento."},{status:400});
  }
  const {id}=await context.params;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)){
    return Response.json({erro:"Conversa inválida."},{status:400});
  }
  await ensureWhatsappInboxSchema();
  const r=await db.query(`UPDATE whatsapp_threads SET aba_atendimento=$2,atualizado_em=now()
    WHERE id=$1 AND ativo=true RETURNING id,aba_atendimento`,[id,body.aba_atendimento]);
  if(!r.rowCount)return Response.json({erro:"Conversa não encontrada."},{status:404});
  return Response.json({ok:true,conversa:r.rows[0]});
}
