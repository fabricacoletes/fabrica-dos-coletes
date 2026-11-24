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

function falhaMidia(mediaFailure:string,message:string){return Object.assign(new Error(message),{mediaFailure});}
async function requisitarMidia(url:string,options:RequestInit){
  try{return await fetch(url,options);}catch{throw falhaMidia('REDE_TIMEOUT','A conexão com a mídia não respondeu.');}
}
function falhaHttp(status:number,origem:boolean){
  if(status===401||status===403)return falhaMidia('ACESSO_META','Acesso à mídia não autorizado pela Meta.');
  if(status===429)return falhaMidia('LIMITE_META','Limite temporário de consultas da Meta.');
  return falhaMidia(origem?'ORIGEM_INDISPONIVEL':'DOWNLOAD_INDISPONIVEL',origem?'Não foi possível localizar a mídia original.':'Não foi possível baixar a mídia original.');
}

export async function obterConteudoMidiaWhatsapp(mediaId:string){
  const token=process.env.META_ACCESS_TOKEN;
  const version=process.env.META_GRAPH_VERSION;
  if(!token||!version)throw falhaMidia('CONFIGURACAO_META','Credenciais Meta não configuradas.');

  const metaResp=await requisitarMidia("https://graph.facebook.com/"+version+"/"+mediaId,{
    headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(20000)
  });
  const meta=await metaResp.json().catch(()=>({}));
  if(!metaResp.ok||!meta.url)throw falhaHttp(meta?.error?.code===190?401:metaResp.status,true);

  const fileResp=await requisitarMidia(meta.url,{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(30000)});
  if(!fileResp.ok)throw falhaHttp(fileResp.status,false);

  const mime=String(meta.mime_type||fileResp.headers.get("content-type")||"application/octet-stream");
  let bytes:Buffer;
  try{bytes=Buffer.from(await fileResp.arrayBuffer());}catch{throw falhaMidia('REDE_TIMEOUT','A transferência da mídia não foi concluída.');}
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


