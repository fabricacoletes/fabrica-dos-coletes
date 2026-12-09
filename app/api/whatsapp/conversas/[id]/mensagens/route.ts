import {ultimaEntradaParaLeitura,marcarConversaLidaAte} from "@/lib/whatsapp-unread";
import {ensureWhatsappOwnershipSchema,assumirParaEnvio} from "@/lib/whatsapp-ownership";
import {readStoredFile as readFile} from "@/lib/private-file-storage";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { enviarDocumentoWhatsapp, enviarMidiaWhatsapp, enviarTextoWhatsapp } from "@/lib/meta-whatsapp";
import { montarRespostaPorComando } from "@/lib/whatsapp-auto-reply";

export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();
  await ensureWhatsappOwnershipSchema();

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));
  let texto=String(body.texto??"").trim();
  if(!texto)return Response.json({ok:false,erro:"Mensagem vazia."},{status:400});

  let resposta:any=null;
  if(body.reply_to){
    if(typeof body.reply_to!=="string"||!/^[-a-f0-9]{36}$/i.test(body.reply_to))return Response.json({erro:"Mensagem original inválida."},{status:400});
    resposta=(await db.query("SELECT id,meta_message_id,texto,tipo,nome_arquivo FROM whatsapp_thread_mensagens WHERE id=$1 AND thread_id=$2 AND excluido_em IS NULL AND tipo NOT IN ('SYSTEM','REVOKE')",[body.reply_to,id])).rows[0];
    if(!resposta?.meta_message_id)return Response.json({erro:"A mensagem original não está disponível para responder no WhatsApp."},{status:409});
  }
  let comandoPronto:any=null;
  if(texto.startsWith("/")){
    comandoPronto=await montarRespostaPorComando(texto,{manual:true});
    if(!comandoPronto){
      return Response.json({ok:false,erro:"Este comando não existe ou está inativo."},{status:409});
    }
    texto=String(comandoPronto.texto||"").trim();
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

  let envioConfirmado=false;
  try{
    await assumirParaEnvio(id,session.userId);
    const leituraAte=await ultimaEntradaParaLeitura(id);
    const assinatura="*"+session.nome+" - Vendedor*";
    let textoEnviado="";
    let m:any={rows:[]};

    if(texto){
      textoEnviado=assinatura+"\n"+texto;
      const enviado=await enviarTextoWhatsapp(
        thread.rows[0].wa_id,
        textoEnviado,
        thread.rows[0].phone_number_id,
        {automatico:false,origem:"VENDEDOR",replyTo:resposta?.meta_message_id}
      );
      const metaId=enviado?.messages?.[0]?.id??null;
      if(!metaId)throw Object.assign(new Error("Não foi possível confirmar o envio com o WhatsApp. Confira a conversa antes de tentar novamente."),{status:503,envio_incerto:true});
      envioConfirmado=true;

      m=await db.query(`
        INSERT INTO whatsapp_thread_mensagens
          (thread_id,meta_message_id,direcao,tipo,texto,status,enviado_por,enviado_por_nome,raw_json)
        VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4,$5,$6)
        RETURNING *
      `,[id,metaId,textoEnviado,session.userId,session.nome,{...enviado,...(resposta?{reply_to:{id:resposta.id,meta_message_id:resposta.meta_message_id,texto:resposta.texto||resposta.nome_arquivo||"["+resposta.tipo+"]"}}:{})}]);
      await marcarConversaLidaAte(id,leituraAte);
    }

    if(!texto&&!comandoPronto?.arquivo_path){
      return Response.json({ok:false,erro:"Este comando não possui texto nem anexo."},{status:400});
    }

    if(comandoPronto?.arquivo_path&&comandoPronto?.arquivo_tipo){
      const bytes=await readFile(comandoPronto.arquivo_path);
      let midiaEnviada:any;
      if(comandoPronto.arquivo_tipo==="IMAGE"){
        midiaEnviada=await enviarMidiaWhatsapp({
          waId:thread.rows[0].wa_id,
          bytes,
          filename:comandoPronto.arquivo_nome||"imagem",
          mimeType:comandoPronto.arquivo_mime_type||"image/jpeg",
          tipo:"image",
          phoneNumberIdOverride:thread.rows[0].phone_number_id,
          options:{automatico:false,origem:"COMANDO_MANUAL"}
        });
      }else{
        midiaEnviada=await enviarDocumentoWhatsapp({
          waId:thread.rows[0].wa_id,
          bytes,
          filename:comandoPronto.arquivo_nome||"documento",
          mimeType:comandoPronto.arquivo_mime_type||"application/pdf",
          phoneNumberIdOverride:thread.rows[0].phone_number_id
        });
      }

      const tipoMidia=comandoPronto.arquivo_tipo==="IMAGE"?"IMAGE":"DOCUMENT";
      if(!midiaEnviada?.messages?.[0]?.id)throw Object.assign(new Error("Não foi possível confirmar o envio do arquivo com o WhatsApp. Confira a conversa antes de tentar novamente."),{status:503,envio_incerto:true});
      envioConfirmado=true;
      await db.query(`
        INSERT INTO whatsapp_thread_mensagens
          (thread_id,meta_message_id,direcao,tipo,texto,media_id,mime_type,nome_arquivo,status,enviado_por,enviado_por_nome,raw_json)
        VALUES ($1,$2,'SAIDA',$3,NULL,$4,$5,$6,'ENVIADA',$7,$8,$9)
      `,[
        id,
        midiaEnviada?.messages?.[0]?.id??null,
        tipoMidia,
        midiaEnviada?.media_id??null,
        comandoPronto.arquivo_mime_type??null,
        comandoPronto.arquivo_nome??null,
        session.userId,
        session.nome,
        {...midiaEnviada,origem:"COMANDO_MANUAL",comando:comandoPronto.comando}
      ]);
    }

    if(!texto)await marcarConversaLidaAte(id,leituraAte);
    const ultimaMensagem=textoEnviado||(
      comandoPronto?.arquivo_tipo==="IMAGE"?"[IMAGEM ENVIADA]":"[DOCUMENTO ENVIADO]"
    );
    await db.query(`
      UPDATE whatsapp_threads
         SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now()
       WHERE id=$2
    `,[ultimaMensagem,id]);

    return Response.json({ok:true,mensagem:m.rows[0]??null});
  }catch(error:any){
    if(envioConfirmado){
      console.warn("[whatsapp-envio-confirmado-atualizacao-falhou]",JSON.stringify({threadId:id}));
      return Response.json({ok:false,envio_confirmado:true,erro:"O WhatsApp confirmou o envio, mas a operação não foi concluída no sistema. Atualize a conversa antes de tentar novamente."},{status:503});
    }
    if(Number(error?.codigo)===131047){
      const falha=await db.query(`INSERT INTO whatsapp_thread_mensagens
        (thread_id,direcao,tipo,texto,status,enviado_por,enviado_por_nome,raw_json)
        VALUES($1,'SAIDA','TEXT',$2,'FALHA',$3,$4,$5) RETURNING id`,[id,"*"+session.nome+" - Vendedor*\n"+texto,session.userId,session.nome,{erro_envio:{codigo:131047}}]);
      return Response.json({ok:false,erro:error.message,codigo:131047,mensagem_id:falha.rows[0]?.id},{status:409});
    }
    return Response.json({ok:false,erro:error?.message??"Não foi possível enviar.",envio_incerto:error?.envio_incerto===true},{status:error?.status||400});
  }
}
