import { mkdir} from "node:fs/promises";
import {writeStoredFile} from "@/lib/private-file-storage";
import { randomUUID } from "node:crypto";
import path from "node:path";

function extensionFor(mime:string){
  if(mime.includes("pdf"))return ".pdf";
  if(mime.includes("png"))return ".png";
  if(mime.includes("jpeg")||mime.includes("jpg"))return ".jpg";
  if(mime.includes("webp"))return ".webp";
  if(mime.includes("ogg"))return ".ogg";
  if(mime.includes("mpeg"))return ".mp3";
  if(mime.includes("mp4"))return ".mp4";
  return "";
}

export async function obterConteudoMidiaWhatsapp(mediaId:string){
  const token=process.env.META_ACCESS_TOKEN;
  const version=process.env.META_GRAPH_VERSION;
  if(!token||!version)throw new Error("Credenciais Meta não configuradas.");

  const metaResp=await fetch("https://graph.facebook.com/"+version+"/"+mediaId,{
    headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(20000)
  });
  const meta=await metaResp.json().catch(()=>({}));
  if(!metaResp.ok||!meta.url)throw new Error(meta?.error?.message||"Não foi possível localizar a mídia.");

  const fileResp=await fetch(meta.url,{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(30000)});
  if(!fileResp.ok)throw new Error("Não foi possível baixar a mídia.");

  const mime=String(meta.mime_type||fileResp.headers.get("content-type")||"application/octet-stream");
  const bytes=Buffer.from(await fileResp.arrayBuffer());
  return {bytes,mimeType:mime,filename:typeof meta.filename==="string"?meta.filename:null};
}

export async function baixarMidiaWhatsapp(mediaId:string){
  const {bytes,mimeType:mime}=await obterConteudoMidiaWhatsapp(mediaId);
  const base=process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads";
  const dir=path.join(base,"whatsapp");
  await mkdir(dir,{recursive:true});
  const filename=randomUUID()+extensionFor(mime);
  const full=path.join(dir,filename);
  await writeStoredFile(full,bytes);

  return {path:full,mimeType:mime,size:bytes.length,filename};
}


