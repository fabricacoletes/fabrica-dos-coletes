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
    SELECT id,thread_id,direcao,tipo,media_id,media_path,mime_type,nome_arquivo,raw_json
    FROM whatsapp_thread_mensagens
    WHERE id=$1
    LIMIT 1
  `,[id]);

  if(!result.rowCount)return new Response("Mídia não encontrada.",{status:404});
  const mensagem=result.rows[0];

  // Preserve the exact sent PDF without depending on Meta or the media volume.
  const pdfBase64=mensagem.raw_json?.pdf_base64;
  if(mensagem.mime_type==="application/pdf"&&typeof pdfBase64==="string"){
    const bytes=Buffer.from(pdfBase64,"base64");
    if(bytes.subarray(0,5).toString()==="%PDF-"){
      const safeName=String(mensagem.nome_arquivo||"orcamento.pdf").replace(/[\r\n"]/g,"_");
      return new Response(bytes,{headers:{
        "Content-Type":"application/pdf",
        "Content-Disposition":`inline; filename="${safeName}"`,
        "Cache-Control":"private, no-store"
      }});
    }
  }
  // Legacy generated budgets have no stored bytes. Open the current ERP
  // version, only after checking this message's thread/process association.
  const processoId=mensagem.raw_json?.processo_id;
  if(!pdfBase64&&mensagem.mime_type==="application/pdf"&&
      mensagem.raw_json?.origem==="FLUXO_PUBLICADO_ESTRITO"&&
      mensagem.raw_json?.bloco==="gerar-orcamento-pdf"&&
      typeof processoId==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(processoId)){
    const vinculo=await db.query(`SELECT p.id FROM processos p
      JOIN whatsapp_threads t ON t.processo_id=p.id
      WHERE t.id=$1 AND p.id=$2 AND p.ativo=true
        AND p.fase IN ('ORCAMENTO','VENDA') LIMIT 1`,[mensagem.thread_id,processoId]);
    if(vinculo.rowCount)return new Response(null,{status:302,headers:{
      Location:"/api/orcamentos/"+processoId+"/pdf",
      "Cache-Control":"private, no-store"
    }});
  }

  // Older outbound PDFs predate executor metadata. Match the explicit
  // document number AND the current thread's linked process, never the name alone.
  const numeroLegado=/^#(\d+)\s*[-–]\s*.+\.pdf$/i.exec(String(mensagem.nome_arquivo||""));
  if(!pdfBase64&&!processoId&&mensagem.direcao==="SAIDA"&&mensagem.tipo==="DOCUMENT"&&
      mensagem.mime_type==="application/pdf"&&numeroLegado){
    const vinculo=await db.query(`SELECT p.id FROM processos p
      JOIN whatsapp_threads t ON t.processo_id=p.id
      WHERE t.id=$1 AND p.numero::text=$2 AND p.ativo=true
        AND p.fase IN ('ORCAMENTO','VENDA') LIMIT 1`,[mensagem.thread_id,numeroLegado[1]]);
    if(vinculo.rowCount===1)return new Response(null,{status:302,headers:{
      Location:"/api/orcamentos/"+vinculo.rows[0].id+"/pdf",
      "Cache-Control":"private, no-store"
    }});
  }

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
