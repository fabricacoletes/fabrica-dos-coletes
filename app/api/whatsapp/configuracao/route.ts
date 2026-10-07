import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappSchema } from "@/lib/ensure-whatsapp-schema";
import { atendimentoHumanoDisponivel } from "@/lib/whatsapp-hours";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureWhatsappSchema();

  const result = await db.query("SELECT * FROM whatsapp_configuracao WHERE id=1");
  const c = result.rows[0];

  const humanoDisponivel = atendimentoHumanoDisponivel(new Date(), {
    segSexInicio:String(c.humano_seg_sex_inicio).slice(0,5),
    segSexFim:String(c.humano_seg_sex_fim).slice(0,5),
    sabInicio:String(c.humano_sab_inicio).slice(0,5),
    sabFim:String(c.humano_sab_fim).slice(0,5),
    domingo:Boolean(c.humano_domingo),
  }, c.timezone);

  const meta = {
    app_id_configurado:Boolean(process.env.META_APP_ID),
    phone_number_id_configurado:Boolean(process.env.META_PHONE_NUMBER_ID),
    waba_id_configurado:Boolean(process.env.META_WABA_ID),
    access_token_configurado:Boolean(process.env.META_ACCESS_TOKEN),
    webhook_token_configurado:Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
    app_secret_configurado:Boolean(process.env.META_APP_SECRET),
    graph_version_configurada:Boolean(process.env.META_GRAPH_VERSION),
  };

  const conectado = meta.phone_number_id_configurado &&
    meta.waba_id_configurado &&
    meta.access_token_configurado &&
    meta.webhook_token_configurado;

  return Response.json({
    ...c,
    conectado,
    meta,
    atendimento_humano_disponivel:humanoDisponivel,
  });
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureWhatsappSchema();

  const body = await request.json().catch(()=>null);

  await db.query(
    `UPDATE whatsapp_configuracao SET
      numero=$1,
      ia_24h=$2,
      automacao_ativa=$3,
      comandos_ativos=$4,
      mensagens_automaticas_ativas=$5,
      fluxo_ia_ativo=$6,
      followups_ativos=$7,
      followups_config=COALESCE($8::jsonb,followups_config),
      humano_seg_sex_inicio=$9,
      humano_seg_sex_fim=$10,
      humano_sab_inicio=$11,
      humano_sab_fim=$12,
      humano_domingo=$13,
      timezone=$14,
      pix_chave=$15,
      pix_titular=$16,
      pix_cnpj=$17,
      pix_banco=$18,
      atualizado_por=$19,
      atualizado_em=now()
     WHERE id=1`,
    [
      body?.numero || "+55 71 98831-3337",
      body?.automacao_ativa === true && body?.ia_24h === true,
      body?.automacao_ativa === true,
      body?.automacao_ativa === true && body?.comandos_ativos === true,
      body?.automacao_ativa === true && body?.mensagens_automaticas_ativas === true,
      body?.automacao_ativa === true && body?.fluxo_ia_ativo === true,
      body?.automacao_ativa === true && body?.fluxo_ia_ativo === true && body?.followups_ativos === true,
      Array.isArray(body?.followups_config)?JSON.stringify(body.followups_config):null,
      body?.humano_seg_sex_inicio || "08:00",
      body?.humano_seg_sex_fim || "18:00",
      body?.humano_sab_inicio || "08:00",
      body?.humano_sab_fim || "14:00",
      Boolean(body?.humano_domingo),
      body?.timezone || "America/Bahia",
      body?.pix_chave || null,
      body?.pix_titular || null,
      body?.pix_cnpj || null,
      body?.pix_banco || null,
      session.userId,
    ]
  );

  return Response.json({ ok:true });
}
