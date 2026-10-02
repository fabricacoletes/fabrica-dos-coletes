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

  return Response.json({
    ...c,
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
      humano_seg_sex_inicio=$3,
      humano_seg_sex_fim=$4,
      humano_sab_inicio=$5,
      humano_sab_fim=$6,
      humano_domingo=$7,
      timezone=$8,
      pix_chave=$9,
      pix_titular=$10,
      pix_cnpj=$11,
      pix_banco=$12,
      atualizado_por=$13,
      atualizado_em=now()
     WHERE id=1`,
    [
      body?.numero || "+55 71 98831-3337",
      body?.ia_24h !== false,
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
