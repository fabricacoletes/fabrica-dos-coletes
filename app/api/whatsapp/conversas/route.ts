import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureWhatsappInboxSchema();

  const r=await db.query(`
    SELECT
      t.*,
      c.nome AS cliente_nome,
      p.numero AS processo_numero,
      p.equipe_empresa,
      p.status AS processo_status,
      p.status_financeiro
    FROM whatsapp_threads t
    LEFT JOIN clientes c ON c.id=t.cliente_id
    LEFT JOIN processos p ON p.id=t.processo_id
    WHERE t.ativo=true
    ORDER BY t.ultima_mensagem_em DESC NULLS LAST,t.criado_em DESC
    LIMIT 200
  `);

  return Response.json({conversas:r.rows});
}
