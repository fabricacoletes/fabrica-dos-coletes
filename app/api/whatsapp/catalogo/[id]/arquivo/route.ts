export const runtime="nodejs";

import {readStoredFile as readFile} from "@/lib/private-file-storage";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const r=await db.query(`
    SELECT nome_arquivo,mime_type,arquivo_path
    FROM whatsapp_catalogo_midias
    WHERE id=$1
    LIMIT 1
  `,[id]);

  if(!r.rowCount)return Response.json({ok:false,erro:"Mídia não encontrada."},{status:404});

  try{
    const row=r.rows[0];
    const bytes=await readFile(row.arquivo_path);
    return new Response(bytes,{
      headers:{
        "Content-Type":row.mime_type||"application/octet-stream",
        "Content-Disposition":"inline",
        "Cache-Control":"private, max-age=3600"
      }
    });
  }catch{
    return Response.json({ok:false,erro:"Arquivo indisponível."},{status:404});
  }
}
