import fs from "fs/promises";
import path from "path";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";

const MIME_EXT:Record<string,string>={
  "image/jpeg":"jpg",
  "image/png":"png",
  "image/webp":"webp"
};

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return new Response("Não autorizado.",{status:401});
  await ensureClientPhotoSchema();

  const {id}=await context.params;
  const r=await db.query("SELECT foto_path,foto_mime FROM clientes WHERE id=$1",[id]);
  if(!r.rowCount||!r.rows[0].foto_path)return new Response("Foto não encontrada.",{status:404});

  try{
    const data=await fs.readFile(r.rows[0].foto_path);
    return new Response(data,{headers:{
      "Content-Type":r.rows[0].foto_mime||"application/octet-stream",
      "Cache-Control":"private, max-age=300"
    }});
  }catch{
    return new Response("Foto não encontrada.",{status:404});
  }
}

export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureClientPhotoSchema();

  const {id}=await context.params;
  const cliente=await db.query("SELECT id FROM clientes WHERE id=$1",[id]);
  if(!cliente.rowCount)return Response.json({ok:false,erro:"Cliente não encontrado."},{status:404});

  const form=await request.formData();
  const arquivo=form.get("foto");
  if(!(arquivo instanceof File))return Response.json({ok:false,erro:"Selecione uma foto."},{status:400});
  if(!MIME_EXT[arquivo.type])return Response.json({ok:false,erro:"Use uma imagem JPG, PNG ou WEBP."},{status:400});
  if(arquivo.size>5*1024*1024)return Response.json({ok:false,erro:"A foto deve ter no máximo 5 MB."},{status:400});

  const dir=path.join(process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads","clientes");
  await fs.mkdir(dir,{recursive:true});
  const destino=path.join(dir,id+"."+MIME_EXT[arquivo.type]);
  await fs.writeFile(destino,Buffer.from(await arquivo.arrayBuffer()));

  const fotoUrl="/api/clientes/"+id+"/foto";
  await db.query(
    "UPDATE clientes SET foto_path=$1,foto_mime=$2,foto_url=$3,atualizado_em=now() WHERE id=$4",
    [destino,arquivo.type,fotoUrl,id]
  );

  return Response.json({ok:true,foto_url:fotoUrl});
}
