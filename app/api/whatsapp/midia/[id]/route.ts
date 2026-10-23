import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { baixarMidiaWhatsapp } from "@/lib/meta-whatsapp-media";

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return new Response("Não autorizado.",{status:401});
  await ensureWhatsappInboxSchema();

  const {id}=await context.params;
  const result=await db.query(`
    SELECT id,media_id,media_path,mime_type,nome_arquivo,raw_json
    FROM whatsapp_thread_mensagens
    WHERE id=$1
    LIMIT 1
  `,[id]);

  if(!result.rowCount)return new Response("Mídia não encontrada.",{status:404});
  const mensagem=result.rows[0];

  let mediaPath=mensagem.media_path as string|null;
  let mimeType=mensagem.mime_type as string|null;
  let nomeArquivo=mensagem.nome_arquivo as string|null;

  // Envios antigos guardaram o ID do upload apenas no retorno bruto da Meta.
  const mediaId=mensagem.media_id||mensagem.raw_json?.media_id;
  if(!mediaPath && mediaId){
    try{
      const media=await baixarMidiaWhatsapp(mediaId);
      mediaPath=media.path;
      mimeType=mimeType||media.mimeType;
      nomeArquivo=nomeArquivo||media.filename;

      await db.query(`
        UPDATE whatsapp_thread_mensagens
           SET media_path=$1,
               media_id=COALESCE(media_id,$5),
               mime_type=COALESCE(mime_type,$2),
               nome_arquivo=COALESCE(nome_arquivo,$3)
         WHERE id=$4
      `,[mediaPath,media.mimeType,media.filename,id,mediaId]);
    }catch(error:any){
      console.error("[whatsapp-media-preview]",String(error?.message??error));
      return new Response("Não foi possível baixar a mídia.",{status:502});
    }
  }

  if(!mediaPath)return new Response("Mídia indisponível.",{status:404});

  try{
    const body=await readFile(mediaPath);
    const safeName=String(nomeArquivo||"arquivo").replace(/[\r\n"]/g,"_");
    return new Response(body,{
      status:200,
      headers:{
        "Content-Type":mimeType||"application/octet-stream",
        "Content-Disposition":`inline; filename="${safeName}"`,
        "Cache-Control":"private, max-age=3600"
      }
    });
  }catch(error:any){
    console.error("[whatsapp-media-file]",String(error?.message??error));
    return new Response("Arquivo indisponível.",{status:404});
  }
}
