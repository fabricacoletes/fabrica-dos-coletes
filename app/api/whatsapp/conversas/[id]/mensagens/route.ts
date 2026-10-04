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

  const thread=await db.query("SELECT wa_id,phone_number_id FROM whatsapp_threads WHERE id=$1 AND ativo=true",[id]);
  if(!thread.rowCount)return Response.json({ok:false,erro:"Conversa não encontrada."},{status:404});

  try{
    const enviado=await enviarTextoWhatsapp(thread.rows[0].wa_id,texto,thread.rows[0].phone_number_id);
    const metaId=enviado?.messages?.[0]?.id??null;

    const m=await db.query(`
      INSERT INTO whatsapp_thread_mensagens
        (thread_id,meta_message_id,direcao,tipo,texto,status,enviado_por,enviado_por_nome,raw_json)
      VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4,$5,$6)
      RETURNING *
    `,[id,metaId,texto,session.userId,session.nome,enviado]);

    await db.query(`
      UPDATE whatsapp_threads
         SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now()
       WHERE id=$2
    `,[texto,id]);

    return Response.json({ok:true,mensagem:m.rows[0]});
  }catch(error:any){
    return Response.json({ok:false,erro:error?.message??"Não foi possível enviar."},{status:400});
  }
}
