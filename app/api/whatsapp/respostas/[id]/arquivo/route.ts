export const runtime="nodejs";

import { randomUUID } from "crypto";
import { mkdir, unlink} from "fs/promises";
import {writeStoredFile} from "@/lib/private-file-storage";
import path from "path";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

const UPLOAD_DIR=process.env.UPLOAD_DIR||"/data/uploads";
const MAX_FILE_SIZE=20*1024*1024;
const TIPOS_PERMITIDOS=new Set([
  "image/jpeg","image/png","image/webp",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel"
]);

export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappAutomationSchema();

  const {id}=await context.params;
  const atual=await db.query(
    "SELECT id,arquivo_path FROM whatsapp_respostas_automaticas WHERE id=$1 LIMIT 1",
    [id]
  );
  if(!atual.rowCount)return Response.json({ok:false,erro:"Comando não encontrado."},{status:404});

  const form=await request.formData();
  const arquivo=form.get("arquivo");
  if(!(arquivo instanceof File)||arquivo.size<=0){
    return Response.json({ok:false,erro:"Selecione uma imagem ou documento."},{status:400});
  }
  if(arquivo.size>MAX_FILE_SIZE){
    return Response.json({ok:false,erro:"O arquivo deve ter no máximo 20 MB."},{status:400});
  }
  if(!TIPOS_PERMITIDOS.has(arquivo.type)){
    return Response.json({ok:false,erro:"Formato não permitido. Use JPG, PNG, WEBP, PDF, DOC, DOCX, XLS ou XLSX."},{status:400});
  }

  const ext=path.extname(arquivo.name).toLowerCase()||".bin";
  const dir=path.join(UPLOAD_DIR,"whatsapp-comandos",id);
  const destino=path.join(dir,randomUUID()+ext);
  try{
    await mkdir(dir,{recursive:true});
    await writeStoredFile(destino,Buffer.from(await arquivo.arrayBuffer()));
  }catch(error:any){
    // Remove somente o novo arquivo incompleto; preserva o anexo já cadastrado.
    await unlink(destino).catch(()=>{});
    const cheio=error?.code==='ENOSPC'||error?.code==='EDQUOT';
    return Response.json({ok:false,erro:cheio
      ?'O armazenamento do servidor está cheio. O texto do comando foi preservado. Amplie o espaço e tente salvar o anexo novamente.'
      :'Não foi possível salvar o anexo no servidor. O texto do comando foi preservado. Tente novamente.',
      codigo:cheio?'ARMAZENAMENTO_CHEIO':'FALHA_GRAVACAO'},
      {status:cheio?507:500});
  }

  const arquivoTipo=arquivo.type.startsWith("image/")?"IMAGE":"DOCUMENT";
  const anterior=atual.rows[0].arquivo_path as string|null;

  await db.query(`
    UPDATE whatsapp_respostas_automaticas
       SET arquivo_nome=$1,
           arquivo_mime_type=$2,
           arquivo_path=$3,
           arquivo_tipo=$4,
           atualizado_em=now()
     WHERE id=$5
  `,[arquivo.name,arquivo.type,destino,arquivoTipo,id]);

  if(anterior&&anterior!==destino){
    await unlink(anterior).catch(()=>{});
  }

  return Response.json({
    ok:true,
    arquivo:{nome:arquivo.name,mime_type:arquivo.type,tipo:arquivoTipo}
  });
}

export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappAutomationSchema();

  const {id}=await context.params;
  const atual=await db.query(
    "SELECT arquivo_path FROM whatsapp_respostas_automaticas WHERE id=$1 LIMIT 1",
    [id]
  );
  if(!atual.rowCount)return Response.json({ok:false,erro:"Comando não encontrado."},{status:404});

  const arquivoPath=atual.rows[0].arquivo_path as string|null;
  await db.query(`
    UPDATE whatsapp_respostas_automaticas
       SET arquivo_nome=NULL,
           arquivo_mime_type=NULL,
           arquivo_path=NULL,
           arquivo_tipo=NULL,
           atualizado_em=now()
     WHERE id=$1
  `,[id]);

  if(arquivoPath)await unlink(arquivoPath).catch(()=>{});
  return Response.json({ok:true});
}

