import {validarComprovante} from "@/lib/payment-receipt";
export const runtime="nodejs";

import { randomUUID } from "crypto";
import { mkdir, unlink } from "fs/promises";
import {writeStoredFile} from "@/lib/private-file-storage";
import path from "path";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

const UPLOAD_DIR=process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads";
const MAX_FILE_SIZE=20*1024*1024;
const TIPOS=new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);

async function ensureTable(){
  await db.query(`
    CREATE TABLE IF NOT EXISTS processo_anexos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      processo_id UUID NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
      nome_arquivo TEXT NOT NULL,
      mime_type TEXT,
      arquivo_path TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'OUTRO',
      observacao TEXT,
      enviado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_processo_anexos_processo
      ON processo_anexos(processo_id,criado_em DESC);
  `);
}

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureTable();
  const {id}=await context.params;
  const r=await db.query(`
    SELECT a.id,a.nome_arquivo,a.mime_type,a.categoria,a.observacao,a.criado_em,
           v.nome AS enviado_por_nome
    FROM processo_anexos a
    LEFT JOIN vendedores v ON v.id=a.enviado_por
    WHERE a.processo_id=$1
    ORDER BY a.criado_em DESC
  `,[id]);
  return Response.json({ok:true,arquivos:r.rows});
}

export async function POST(
  request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureTable();
  const {id}=await context.params;
  const form=await request.formData();
  const arquivo=form.get("arquivo");
  const categoria=String(form.get("categoria")||"OUTRO").trim().toUpperCase();
  const observacao=String(form.get("observacao")||"").trim()||null;

  if(!(arquivo instanceof File)||arquivo.size<=0){
    return Response.json({ok:false,erro:"Selecione um arquivo."},{status:400});
  }
  if(arquivo.size>MAX_FILE_SIZE){
    return Response.json({ok:false,erro:"O arquivo deve ter no máximo 20 MB."},{status:400});
  }
  let tipoArquivo=arquivo.type;
  if(/\.(pdf|png|jpe?g)$/i.test(arquivo.name)){
    try{tipoArquivo=(await validarComprovante(arquivo,MAX_FILE_SIZE)).mime;}
    catch(error:any){return Response.json({ok:false,erro:error.message},{status:400});}
  }
  if(!TIPOS.has(tipoArquivo)){
    return Response.json({ok:false,erro:"Formato de arquivo não permitido."},{status:400});
  }

  const client=await db.connect();
  let destino:string|null=null;
  let commitIniciado=false;
  try{
    await client.query("BEGIN");
    const existe=await client.query("SELECT id FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",[id]);
    if(!existe.rowCount){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Processo não encontrado."},{status:404});
    }
    const ext=path.extname(arquivo.name).toLowerCase()||".bin";
    const dir=path.join(UPLOAD_DIR,"processos",id);
    await mkdir(dir,{recursive:true});
    destino=path.join(dir,randomUUID()+ext);
    await writeStoredFile(destino,Buffer.from(await arquivo.arrayBuffer()));
    const r=await client.query(`
      INSERT INTO processo_anexos
        (processo_id,nome_arquivo,mime_type,arquivo_path,categoria,observacao,enviado_por)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING id,nome_arquivo,mime_type,categoria,observacao,criado_em
    `,[id,arquivo.name,tipoArquivo,destino,categoria,observacao,session.userId]);
    commitIniciado=true;
    await client.query("COMMIT");
    return Response.json({ok:true,arquivo:r.rows[0]},{status:201});
  }catch{
    await client.query("ROLLBACK").catch(()=>{});
    // Após início do COMMIT, uma resposta perdida não prova que houve rollback.
    // Preserve o arquivo: ele pode estar vinculado por uma transação confirmada.
    if(commitIniciado){
      return Response.json({ok:false,resultado_incerto:true,erro:"Não foi possível confirmar o resultado. Consulte a lista de anexos antes de reenviar."},{status:503});
    }
    if(destino)await unlink(destino).catch(()=>{});
    return Response.json({ok:false,erro:"Não foi possível salvar o arquivo."},{status:500});
  }finally{
    client.release();
  }
}
