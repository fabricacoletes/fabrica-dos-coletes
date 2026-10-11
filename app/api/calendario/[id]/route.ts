import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PUT(request: Request, context: { params: Promise<{ id:string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;
  if(!uuid.test(id))return Response.json({ok:false,erro:"Identificador de evento inválido."},{status:400});
  const body = await request.json().catch(() => null);
  if (typeof body?.titulo!=="string"||!body.titulo.trim()||!body?.data_inicio) {
    return Response.json({ ok:false, erro:"Título e data são obrigatórios." }, { status:400 });
  }
  const result=await db.query(
    `UPDATE eventos_calendario SET
      titulo=$1, tipo=$2, data_inicio=$3, data_fim=$4, descricao=$5,
      cliente_id=$6, processo_id=$7, concluido=$8, atualizado_em=now()
      WHERE id=$9 AND ativo=true AND COALESCE(origem,'MANUAL')='MANUAL' RETURNING id`,
    [body.titulo.trim(),body.tipo||"MANUAL",body.data_inicio,body.data_fim||null,
     body.descricao||null,body.cliente_id||null,body.processo_id||null,Boolean(body.concluido),id]
  );
  if(!result.rowCount)return Response.json({ok:false,erro:"Evento não encontrado ou protegido por agendamento automático."},{status:404});
  return Response.json({ ok:true });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id:string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;
  if(!uuid.test(id))return Response.json({ok:false,erro:"Identificador de evento inválido."},{status:400});
  const result=await db.query("UPDATE eventos_calendario SET ativo=false, atualizado_em=now() WHERE id=$1 AND ativo=true AND COALESCE(origem,'MANUAL')='MANUAL' RETURNING id",[id]);
  if(!result.rowCount)return Response.json({ok:false,erro:"Evento não encontrado ou protegido por agendamento automático."},{status:404});
  return Response.json({ ok:true });
}
