import {ultimaEntradaParaLeitura,marcarConversaLidaAte} from "@/lib/whatsapp-unread";
import {db} from "@/lib/db";
import {getSession} from "@/lib/auth";
import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
import {ensureWhatsappOwnershipSchema,assumirParaEnvio} from "@/lib/whatsapp-ownership";
import {enviarDocumentoWhatsapp,enviarMidiaWhatsapp} from "@/lib/meta-whatsapp";
export const runtime="nodejs";
const tipos:Record<string,{tipo:"IMAGE"|"VIDEO"|"DOCUMENT"|"AUDIO",max:number}>={
 "image/jpeg":{tipo:"IMAGE",max:5*1024*1024},
 "image/png":{tipo:"IMAGE",max:5*1024*1024},
 "image/webp":{tipo:"IMAGE",max:5*1024*1024},
 "video/mp4":{tipo:"VIDEO",max:16*1024*1024},
 "application/pdf":{tipo:"DOCUMENT",max:16*1024*1024},
 "application/msword":{tipo:"DOCUMENT",max:16*1024*1024},
 "application/vnd.openxmlformats-officedocument.wordprocessingml.document":{tipo:"DOCUMENT",max:16*1024*1024},
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":{tipo:"DOCUMENT",max:16*1024*1024},
 "audio/ogg":{tipo:"AUDIO",max:16*1024*1024},
 "audio/mpeg":{tipo:"AUDIO",max:16*1024*1024},
 "audio/mp4":{tipo:"AUDIO",max:16*1024*1024},
 "audio/aac":{tipo:"AUDIO",max:16*1024*1024}
};
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 const session=await getSession();if(!session)return Response.json({erro:"Não autorizado."},{status:401});
 const {id}=await context.params;
 const tamanho=Number(request.headers.get("content-length")||0);
 if(tamanho>17*1024*1024)return Response.json({erro:"Arquivo muito grande."},{status:413});
 const form=await request.formData().catch(()=>null),file=form?.get("arquivo");
 if(!(file instanceof File))return Response.json({erro:"Selecione um arquivo."},{status:400});
 const tipo=tipos[file.type];
 if(!tipo||file.size<=0||file.size>tipo.max)return Response.json({erro:"Formato ou tamanho de arquivo não permitido."},{status:400});
 const legenda=tipo.tipo==="IMAGE"?String(form?.get("legenda")||"").trim():"";
 if(legenda.length>1024)return Response.json({erro:"A legenda deve ter até 1.024 caracteres."},{status:400});
 const nome=String(file.name||"anexo").replace(/[\\/\x00-\x1f]/g,"_").slice(0,140);
 const bytes=Buffer.from(await file.arrayBuffer());
 await ensureWhatsappInboxSchema();await ensureWhatsappOwnershipSchema();
 const thread=(await db.query(`SELECT t.wa_id,t.phone_number_id,c.ativo AS cliente_ativo FROM whatsapp_threads t
 LEFT JOIN clientes c ON c.id=t.cliente_id WHERE t.id=$1 AND t.ativo=true`,[id])).rows[0];
 if(!thread)return Response.json({erro:"Conversa não encontrada."},{status:404});
 if(thread.cliente_ativo===false)return Response.json({erro:"Cliente inativo."},{status:409});
 try{
  await assumirParaEnvio(id,session.userId);
  const leituraAte=await ultimaEntradaParaLeitura(id);
  const envio=tipo.tipo==="DOCUMENT"
   ?await enviarDocumentoWhatsapp({waId:thread.wa_id,bytes,filename:nome,mimeType:file.type,phoneNumberIdOverride:thread.phone_number_id})
   :await enviarMidiaWhatsapp({waId:thread.wa_id,bytes,filename:nome,mimeType:file.type,
     tipo:tipo.tipo==="IMAGE"?"image":tipo.tipo==="VIDEO"?"video":"audio",caption:legenda||undefined,
     phoneNumberIdOverride:thread.phone_number_id,options:{automatico:false,origem:"VENDEDOR_ANEXO"}});
  const metaId=envio?.messages?.[0]?.id;
  if(!metaId)throw Error("WhatsApp não confirmou o envio.");
  const resumo=legenda|| (tipo.tipo==="IMAGE"?"[FOTO ENVIADA]":tipo.tipo==="VIDEO"?"[VÍDEO ENVIADO]":tipo.tipo==="AUDIO"?"[ÁUDIO ENVIADO]":"[DOCUMENTO ENVIADO]");
  await db.query(`INSERT INTO whatsapp_thread_mensagens
    (thread_id,meta_message_id,direcao,tipo,texto,media_id,mime_type,nome_arquivo,status,enviado_por,enviado_por_nome,raw_json)
    VALUES($1,$2,'SAIDA',$3,$4,$5,$6,$7,'ENVIADA',$8,$9,$10)`,
    [id,metaId,tipo.tipo,resumo,envio.media_id||null,file.type,nome,session.userId,session.nome,
     {...envio,origem:"VENDEDOR_ANEXO"}]);
  await db.query("UPDATE whatsapp_threads SET ultima_mensagem=$2,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$1",[id,resumo]);
  await marcarConversaLidaAte(id,leituraAte);
  return Response.json({ok:true});
 }catch(e:any){return Response.json({erro:e?.message||"Falha ao enviar anexo."},{status:400});}
}

