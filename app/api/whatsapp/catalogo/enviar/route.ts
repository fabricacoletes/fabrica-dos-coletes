import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
import {ensureWhatsappOwnershipSchema,assumirParaEnvio} from "@/lib/whatsapp-ownership";
export const runtime="nodejs";

import {readStoredFile as readFile} from "@/lib/private-file-storage";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { enviarMidiaWhatsapp } from "@/lib/meta-whatsapp";

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const body=await request.json().catch(()=>null);
  const threadId=String(body?.threadId||"").trim();
  const midiaId=String(body?.midiaId||"").trim();
  const categoria=String(body?.categoria||"").trim();
  const enviarTudo=body?.enviarTudo===true;

  if(!threadId){
    return Response.json({ok:false,erro:"Selecione uma conversa antes de enviar."},{status:400});
  }
  if(!midiaId&&!categoria&&!enviarTudo){
    return Response.json({ok:false,erro:"Informe a mídia, a categoria ou o catálogo completo."},{status:400});
  }

  await ensureWhatsappInboxSchema();await ensureWhatsappOwnershipSchema();
  const tr=await db.query(
    "SELECT id,wa_id,phone_number_id FROM whatsapp_threads WHERE id=$1 LIMIT 1",
    [threadId]
  );
  if(!tr.rowCount){
    return Response.json({ok:false,erro:"Conversa não encontrada."},{status:404});
  }

  const thread=tr.rows[0];
  const params:any[]=[];
  let filtro="";
  if(midiaId){
    params.push(midiaId);
    filtro="id=$1";
  }else if(categoria){
    params.push(categoria);
    filtro="categoria=$1 AND ativo=true";
  }else{
    filtro="ativo=true";
  }

  const mr=await db.query(`
    SELECT id,categoria,tipo,nome_arquivo,mime_type,arquivo_path,legenda,ordem,ativo
    FROM whatsapp_catalogo_midias
    WHERE ${filtro}
    ORDER BY ordem,criado_em
  `,params);

  if(!mr.rowCount){
    return Response.json({ok:false,erro:"Nenhuma mídia disponível para envio."},{status:404});
  }

  try{await assumirParaEnvio(threadId,session.userId);}
  catch(e:any){return Response.json({ok:false,erro:e.message},{status:e.status||409});}
  let enviadas=0;
  const erros:string[]=[];

  for(const midia of mr.rows){
    try{
      const bytes=await readFile(midia.arquivo_path);
      const enviado=await enviarMidiaWhatsapp({
        waId:thread.wa_id,
        bytes,
        filename:midia.nome_arquivo,
        mimeType:midia.mime_type,
        tipo:midia.tipo==="VIDEO"?"video":"image",
        caption:midia.legenda||null,
        phoneNumberIdOverride:thread.phone_number_id||null,
        options:{automatico:false,origem:"CATALOGO_MANUAL"}
      });

      await db.query(`
        INSERT INTO whatsapp_thread_mensagens
          (thread_id,meta_message_id,direcao,tipo,texto,media_path,mime_type,nome_arquivo,status,raw_json)
        VALUES
          ($1,$2,'SAIDA',$3,$4,$5,$6,$7,'ENVIADA',$8)
      `,[
        thread.id,
        (enviado as any)?.messages?.[0]?.id??null,
        midia.tipo==="VIDEO"?"VIDEO":"IMAGE",
        midia.legenda||null,
        midia.arquivo_path,
        midia.mime_type,
        midia.nome_arquivo,
        {...enviado,catalogo_midia_id:midia.id,categoria:midia.categoria,origem:"CATALOGO_MANUAL"}
      ]);

      enviadas++;
    }catch(error:any){
      erros.push(midia.nome_arquivo+": "+String(error?.message??error));
    }
  }

  if(!enviadas){
    return Response.json({ok:false,erro:erros[0]||"Não foi possível enviar as mídias."},{status:502});
  }

  await db.query(
    "UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
    [enviadas===1?"[MÍDIA DO CATÁLOGO ENVIADA]":`[CATÁLOGO ENVIADO - ${enviadas} ARQUIVOS]`,thread.id]
  );

  return Response.json({ok:true,enviadas,erros});
}
