import { db } from "@/lib/db";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";
import { reconciliarWhatsappOperacao } from "@/lib/whatsapp-reconcile";
import { mapearConversasParadasPorFluxoAntigo, recuperarConversasParadasPorFluxoAntigo, auditarProcessoWhatsapp3000 } from "@/lib/whatsapp-recovery";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await Promise.all([ensureWhatsappInboxSchema(),ensureClientPhotoSchema(),ensureCommercialNamesNormalized()]);
  await reconciliarWhatsappOperacao({maxMidias:30}).catch(error=>console.error("[whatsapp-reconcile-list]",String(error?.message??error)));
  await mapearConversasParadasPorFluxoAntigo().catch(error=>console.error("[whatsapp-recovery-audit-error]",String(error?.message??error)));
  await recuperarConversasParadasPorFluxoAntigo().catch(error=>console.error("[whatsapp-recovery-run-error]",String(error?.message??error)));
  await auditarProcessoWhatsapp3000().catch(error=>console.error("[whatsapp-audit-3000-error]",String(error?.message??error)));

  const r=await db.query(`
    SELECT
      t.*,
      c.nome AS cliente_nome,
      c.foto_url,
      p.numero AS processo_numero,
      p.fase AS processo_fase,
      COALESCE(p.equipe_empresa,c.equipe_empresa) AS equipe_empresa,
      p.status AS processo_status,
      p.status_financeiro,
      COALESCE((
        SELECT json_agg(json_build_object('id',e.id,'nome',e.nome,'cor',e.cor) ORDER BY e.nome)
        FROM whatsapp_thread_etiquetas wte
        JOIN whatsapp_etiquetas e ON e.id=wte.etiqueta_id
        WHERE wte.thread_id=t.id AND e.ativo=true
      ),'[]'::json) AS etiquetas
    FROM whatsapp_threads t
    LEFT JOIN clientes c ON c.id=t.cliente_id
    LEFT JOIN processos p ON p.id=t.processo_id
    WHERE t.ativo=true
    ORDER BY t.ultima_mensagem_em DESC NULLS LAST,t.criado_em DESC
    LIMIT 200
  `);

  return Response.json({conversas:r.rows});
}
