import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const {id}=await context.params;

  const [thread,msgs]=await Promise.all([
    db.query(`
      SELECT
        t.*,
        c.nome AS cliente_nome,c.whatsapp,c.telefone,c.email,
        p.numero AS processo_numero,p.equipe_empresa,p.status AS processo_status,
        p.status_financeiro,p.valor_total,p.valor_pago,p.data_prevista_entrega,
        v.nome AS vendedor_nome
      FROM whatsapp_threads t
      LEFT JOIN clientes c ON c.id=t.cliente_id
      LEFT JOIN processos p ON p.id=t.processo_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
      WHERE t.id=$1
    `,[id]),
    db.query(`
      SELECT id,direcao,tipo,texto,media_path,mime_type,nome_arquivo,status,criado_em
      FROM whatsapp_thread_mensagens
      WHERE thread_id=$1
      ORDER BY criado_em
      LIMIT 500
    `,[id])
  ]);

  if(!thread.rowCount)return Response.json({ok:false,erro:"Conversa não encontrada."},{status:404});

  await db.query("UPDATE whatsapp_threads SET nao_lidas=0 WHERE id=$1",[id]);

  return Response.json({conversa:thread.rows[0],mensagens:msgs.rows});
}

export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));

  await db.query(`
    UPDATE whatsapp_threads
       SET modo_atendimento=COALESCE($1,modo_atendimento),
           status_atendimento=COALESCE($2,status_atendimento),
           processo_id=COALESCE($3,processo_id),
           atualizado_em=now()
     WHERE id=$4
  `,[
    body.modo_atendimento||null,
    body.status_atendimento||null,
    body.processo_id||null,
    id
  ]);

  return Response.json({ok:true});
}
