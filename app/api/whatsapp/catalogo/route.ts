export const runtime="nodejs";

import { randomUUID } from "crypto";
import { mkdir, unlink} from "fs/promises";
import {writeStoredFile} from "@/lib/private-file-storage";
import path from "path";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

const UPLOAD_DIR=process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads";
const MAX_FILE_SIZE=50*1024*1024;
const MIME_IMAGE=new Set(["image/jpeg","image/png","image/webp"]);
const MIME_VIDEO=new Set(["video/mp4"]);

async function ensureCatalogo(){
  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_catalogo_midias (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      categoria TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('IMAGEM','VIDEO')),
      nome_arquivo TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      arquivo_path TEXT NOT NULL,
      titulo TEXT,
      legenda TEXT,
      ordem INTEGER NOT NULL DEFAULT 0,
      ativo BOOLEAN NOT NULL DEFAULT true,
      criado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE whatsapp_catalogo_midias ADD COLUMN IF NOT EXISTS titulo TEXT;
    CREATE INDEX IF NOT EXISTS idx_whatsapp_catalogo_categoria
      ON whatsapp_catalogo_midias(categoria,ativo,ordem,criado_em);

    UPDATE whatsapp_catalogo_midias
       SET categoria='CAMISA'
     WHERE categoria IN ('CAMISA_FACE_UNICA','CAMISA_DUPLA_FACE');

    UPDATE whatsapp_catalogo_midias
       SET categoria='COLETE'
     WHERE categoria IN ('COLETE_FACE_UNICA','COLETE_DUPLA_FACE');

    UPDATE whatsapp_catalogo_midias
       SET categoria='SHORT'
     WHERE categoria IN ('SHORT_FACE_UNICA','SHORT_DUPLA_FACE');
  `);
}

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureCatalogo();

  const r=await db.query(`
    SELECT id,categoria,tipo,nome_arquivo,mime_type,titulo,legenda,ordem,ativo,criado_em
    FROM whatsapp_catalogo_midias
    ORDER BY categoria,ordem,criado_em
  `);

  return Response.json({ok:true,midias:r.rows});
}

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureCatalogo();

  const form=await request.formData();
  const arquivo=form.get("arquivo");
  const categoria=String(form.get("categoria")||"").trim().toUpperCase();
  const titulo=String(form.get("titulo")||"").trim()||null;
  const legenda=String(form.get("legenda")||"").trim()||null;
  const ordem=Number(form.get("ordem")||0);

  if(!(arquivo instanceof File)||arquivo.size<=0){
    return Response.json({ok:false,erro:"Selecione uma foto ou vídeo."},{status:400});
  }
  if(!categoria){
    return Response.json({ok:false,erro:"Selecione a categoria."},{status:400});
  }
  if(arquivo.size>MAX_FILE_SIZE){
    return Response.json({ok:false,erro:"O arquivo deve ter no máximo 50 MB."},{status:400});
  }

  const tipo=MIME_IMAGE.has(arquivo.type)?"IMAGEM":MIME_VIDEO.has(arquivo.type)?"VIDEO":null;
  if(!tipo){
    return Response.json({ok:false,erro:"Use JPG, PNG, WEBP ou vídeo MP4."},{status:400});
  }

  const ext=path.extname(arquivo.name).toLowerCase()||(tipo==="VIDEO"?".mp4":".jpg");
  const dir=path.join(UPLOAD_DIR,"whatsapp-catalogo");
  await mkdir(dir,{recursive:true});
  const destino=path.join(dir,randomUUID()+ext);
  const client=await db.connect();
  let arquivoCriado=false;
  let commitIniciado=false;
  try{
    await client.query("BEGIN");
    await writeStoredFile(destino,Buffer.from(await arquivo.arrayBuffer()),{flag:"wx"});
    arquivoCriado=true;
    const r=await client.query(`
    INSERT INTO whatsapp_catalogo_midias
      (categoria,tipo,nome_arquivo,mime_type,arquivo_path,titulo,legenda,ordem,ativo,criado_por)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9)
    RETURNING id,categoria,tipo,nome_arquivo,mime_type,titulo,legenda,ordem,ativo,criado_em
  `,[
    categoria,tipo,arquivo.name,arquivo.type,destino,titulo,legenda,
    Number.isFinite(ordem)?Math.trunc(ordem):0,session.userId
  ]);

    commitIniciado=true;
    await client.query("COMMIT");
    return Response.json({ok:true,midia:r.rows[0]},{status:201});
  }catch{
    await client.query("ROLLBACK").catch(()=>{});
    // Uma falha de comunicação no COMMIT não prova que o banco reverteu.
    // Preservar os bytes evita deixar um registro confirmado sem arquivo.
    if(commitIniciado)return Response.json({ok:false,resultado_incerto:true,erro:"Consulte o catálogo antes de reenviar a mídia."},{status:503});
    if(arquivoCriado)await unlink(destino).catch(()=>{});
    return Response.json({ok:false,erro:"Não foi possível salvar a mídia."},{status:500});
  }finally{client.release();}
}

export async function PATCH(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureCatalogo();

  const body=await request.json().catch(()=>null);
  if(!body?.id)return Response.json({ok:false,erro:"Mídia inválida."},{status:400});

  const r=await db.query(`
    UPDATE whatsapp_catalogo_midias
       SET categoria=COALESCE(NULLIF($2,''),categoria),
           titulo=$3,
           legenda=$4,
           ordem=$5,
           ativo=$6,
           atualizado_em=now()
     WHERE id=$1
     RETURNING id,categoria,tipo,nome_arquivo,mime_type,legenda,ordem,ativo,criado_em
  `,[
    body.id,
    String(body.categoria||"").trim().toUpperCase(),
    String(body.titulo||"").trim()||null,
    String(body.legenda||"").trim()||null,
    Number.isFinite(Number(body.ordem))?Math.trunc(Number(body.ordem)):0,
    body.ativo!==false
  ]);

  if(!r.rowCount)return Response.json({ok:false,erro:"Mídia não encontrada."},{status:404});
  return Response.json({ok:true,midia:r.rows[0]});
}

export async function DELETE(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureCatalogo();

  const body=await request.json().catch(()=>null);
  if(!body?.id)return Response.json({ok:false,erro:"Mídia inválida."},{status:400});

  // Primeiro remova o arquivo. Se falhar, preserve o vínculo para nova tentativa.
  // A ausência física (ENOENT) é aceita para recuperar um registro legado órfão.
  const registro=await db.query(
    "SELECT arquivo_path FROM whatsapp_catalogo_midias WHERE id=$1",
    [body.id]
  );
  if(!registro.rowCount)return Response.json({ok:false,erro:"Mídia não encontrada."},{status:404});
  // Nunca permita que um caminho persistido no banco remova arquivos fora do catalogo.
  const raizCatalogo=path.resolve(UPLOAD_DIR,"whatsapp-catalogo");
  const arquivoPath=path.resolve(String(registro.rows[0].arquivo_path||""));
  const relativo=path.relative(raizCatalogo,arquivoPath);
  if(!relativo||relativo.startsWith(".."+path.sep)||relativo===".."||path.isAbsolute(relativo)){
    return Response.json({ok:false,erro:"Caminho da mídia inválido; exclusão bloqueada."},{status:409});
  }
  try{
    await unlink(arquivoPath);
  }catch(error:any){
    if(error?.code!=="ENOENT"){
      return Response.json({ok:false,erro:"Não foi possível remover o arquivo físico; o cadastro foi preservado."},{status:503});
    }
  }
  const r=await db.query("DELETE FROM whatsapp_catalogo_midias WHERE id=$1 RETURNING id",[body.id]);
  if(!r.rowCount)return Response.json({ok:false,erro:"Mídia não encontrada."},{status:404});
  return Response.json({ok:true});
}
