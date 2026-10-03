import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const r=await db.query(`
    SELECT e.id,e.nome,e.cor,count(wte.thread_id)::int AS uso
    FROM whatsapp_etiquetas e
    LEFT JOIN whatsapp_thread_etiquetas wte ON wte.etiqueta_id=e.id
    WHERE e.ativo=true
    GROUP BY e.id,e.nome,e.cor
    ORDER BY e.nome
  `);
  return Response.json({etiquetas:r.rows});
}

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const body=await request.json().catch(()=>({}));
  const nome=String(body.nome??"").trim();
  const cor=String(body.cor??"#64748B").trim()||"#64748B";
  if(!nome)return Response.json({ok:false,erro:"Informe o nome da etiqueta."},{status:400});

  const r=await db.query(`
    INSERT INTO whatsapp_etiquetas(nome,cor)
    VALUES ($1,$2)
    ON CONFLICT (nome) DO UPDATE SET ativo=true,cor=EXCLUDED.cor
    RETURNING id,nome,cor
  `,[nome,cor]);

  return Response.json({ok:true,etiqueta:r.rows[0]},{status:201});
}
