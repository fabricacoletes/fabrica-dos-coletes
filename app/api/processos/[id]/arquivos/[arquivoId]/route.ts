export const runtime="nodejs";

import {readStoredFile as readFile} from "@/lib/private-file-storage";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string;arquivoId:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const {id,arquivoId}=await context.params;

  const r=await db.query(`
    SELECT nome_arquivo,mime_type,arquivo_path
    FROM processo_anexos
    WHERE id=$1 AND processo_id=$2
    LIMIT 1
  `,[arquivoId,id]);

  if(!r.rowCount)return Response.json({ok:false,erro:"Arquivo não encontrado."},{status:404});

  try{
    const row=r.rows[0];
    const bytes=await readFile(row.arquivo_path);
    return new Response(bytes,{
      headers:{
        "Content-Type":row.mime_type||"application/octet-stream",
        "Content-Disposition":`inline; filename*=UTF-8\'\'${encodeURIComponent(String(row.nome_arquivo))}`,
        "Cache-Control":"private, no-store",
        "X-Content-Type-Options":"nosniff"
      }
    });
  }catch{
    return Response.json({ok:false,erro:"Arquivo indisponível."},{status:404});
  }
}
