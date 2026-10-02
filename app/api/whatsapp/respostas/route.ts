import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureWhatsappAutomationSchema();

  const r=await db.query(`
    SELECT id,codigo,nome,gatilhos,texto,ativo
    FROM whatsapp_respostas_automaticas
    ORDER BY nome
  `);

  return Response.json({respostas:r.rows});
}
