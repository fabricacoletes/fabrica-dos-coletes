import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { enviarTextoWhatsapp } from "@/lib/meta-whatsapp";
import { montarRespostaPorComando } from "@/lib/whatsapp-auto-reply";

export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));
  let texto=String(body.texto??"").trim();
  if(!texto)return Response.json({ok:false,erro:"Mensagem vazia."},{status:400});

  if(texto.startsWith("/")){
    const pronta=await montarRespostaPorComando(texto);
    if(pronta?.texto)texto=pronta.texto;
  }

  const thread=await db.query(`
    SELECT t.wa_id,t.phone_number_id,c.ativo AS cliente_ativo
    FROM whatsapp_threads t
    LEFT JOIN clientes c ON c.id=t.cliente_id
    WHERE t.id=$1 AND t.ativo=true
  `,[id]);
  if(!thread.rowCount)return Response.json({ok:false,erro:"Conversa não encontrada."},{status:404});
  if(thread.rows[0].cliente_ativo===false){
    return Response.json({ok:false,erro:"Este cliente está inativo e não pode receber mensagens."},{status:409});
  }

  try{
    const assinatura="*"+session.nome+" - Vendedor*";
    const textoEnviado=assinatura+"\n"+texto;
    const enviado=await enviarTextoWhatsapp(
      thread.rows[0].wa_id,
      textoEnviado,
      thread.rows[0].phone_number_id,
      {automatico:false,origem:"VENDEDOR"}
    );
    const metaId=enviado?.messages?.[0]?.id??null;

    const m=await db.query(`
      INSERT INTO whatsapp_thread_mensagens
        (thread_id,meta_message_id,direcao,tipo,texto,status,enviado_por,enviado_por_nome,raw_json)
      VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4,$5,$6)
      RETURNING *
    `,[id,metaId,textoEnviado,session.userId,session.nome,enviado]);

    await db.query(`
      UPDATE whatsapp_threads
         SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now()
       WHERE id=$2
    `,[textoEnviado,id]);

    return Response.json({ok:true,mensagem:m.rows[0]});
  }catch(error:any){
    return Response.json({ok:false,erro:error?.message??"Não foi possível enviar."},{status:400});
  }
}
