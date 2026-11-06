import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const {id}=await context.params;
 const cursor=new URL(request.url).searchParams.get("antes");
 const [data,mid]=String(cursor||"").split("|");
 if(!data||!mid||!/^\d{4}-\d\d-\d\dT/.test(data)||!/^[0-9a-f-]{36}$/i.test(mid)){
  return Response.json({ok:false,erro:"Cursor inválido"},{status:400});
 }
 const r=await db.query(`
  SELECT * FROM (
   SELECT m.id,m.meta_message_id,jsonb_build_object('reply_to',m.raw_json->'reply_to','context',m.raw_json->'context') AS raw_json,m.direcao,m.tipo,m.texto,m.media_path,m.mime_type,m.nome_arquivo,m.status,
     m.criado_em,m.enviado_por,m.editado_em,COALESCE(m.enviado_por_nome,v.nome) AS enviado_por_nome,
     CASE WHEN m.direcao='ENTRADA' THEN 'CLIENTE'
          WHEN m.enviado_por IS NOT NULL THEN 'USUARIO'
          WHEN COALESCE(m.raw_json->>'origem','')='WHATSAPP_BUSINESS_APP' THEN 'WHATSAPP_BUSINESS_APP'
          ELSE 'IA' END AS origem
   FROM whatsapp_thread_mensagens m
   LEFT JOIN vendedores v ON v.id=m.enviado_por
   WHERE m.thread_id=$1 AND m.excluido_em IS NULL
     AND (m.criado_em,m.id)<($2::timestamptz,$3::uuid)
   ORDER BY m.criado_em DESC,m.id DESC LIMIT 101
  ) historico ORDER BY criado_em ASC,id ASC
 `,[id,data,mid]);
 const rows=r.rows;
 return Response.json({ok:true,mensagens:rows.slice(Math.max(0,rows.length-100)),temMais:rows.length>100},
  {headers:{"Cache-Control":"no-store"}});
}
