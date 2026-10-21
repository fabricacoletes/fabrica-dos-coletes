import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { garantirEtiquetasComerciaisWhatsapp } from "@/lib/whatsapp-label-flow";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();
  await garantirEtiquetasComerciaisWhatsapp();

  const r=await db.query(`
    SELECT e.id,e.nome,e.cor,count(wte.thread_id)::int AS uso
    FROM whatsapp_etiquetas e
    LEFT JOIN whatsapp_thread_etiquetas wte ON wte.etiqueta_id=e.id
    WHERE e.ativo=true
    GROUP BY e.id,e.nome,e.cor
    ORDER BY CASE e.nome
      WHEN 'GERAR ORÇAMENTO' THEN 10
      WHEN 'REPOSIÇÃO' THEN 20
      WHEN 'EM NEGOCIAÇÃO' THEN 30
      WHEN 'CANCELADO' THEN 35
      WHEN 'AGUARDANDO PAGAMENTO' THEN 40
      WHEN 'CRIAR LAYOUT' THEN 50
      WHEN 'LAYOUT EM DESENVOLVIMENTO' THEN 60
      WHEN 'TESTE NO TECIDO' THEN 70
      WHEN 'EM PRODUÇÃO' THEN 80
      WHEN 'NA LOJA PARA RETIRADA' THEN 90
      WHEN 'MATERIAL ENTREGUE' THEN 100
      WHEN 'IMPORTANTE' THEN 110
      ELSE 120
    END,e.nome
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


export async function PUT(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const body=await request.json().catch(()=>({}));
  const id=String(body.id??"").trim();
  const nome=String(body.nome??"").trim();
  const cor=String(body.cor??"#64748B").trim()||"#64748B";
  if(!id)return Response.json({ok:false,erro:"Etiqueta inválida."},{status:400});
  if(!nome)return Response.json({ok:false,erro:"Informe o nome da etiqueta."},{status:400});

  try{
    const r=await db.query(`
      UPDATE whatsapp_etiquetas
      SET nome=$1,cor=$2,ativo=true
      WHERE id=$3
      RETURNING id,nome,cor
    `,[nome,cor,id]);

    if(!r.rows[0])return Response.json({ok:false,erro:"Etiqueta não encontrada."},{status:404});
    return Response.json({ok:true,etiqueta:r.rows[0]});
  }catch(error:any){
    if(String(error?.code)==="23505"){
      return Response.json({ok:false,erro:"Já existe uma etiqueta com esse nome."},{status:409});
    }
    return Response.json({ok:false,erro:"Não foi possível atualizar a etiqueta."},{status:500});
  }
}

export async function DELETE(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const body=await request.json().catch(()=>({}));
  const id=String(body.id??"").trim();
  if(!id)return Response.json({ok:false,erro:"Etiqueta inválida."},{status:400});

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("DELETE FROM whatsapp_thread_etiquetas WHERE etiqueta_id=$1",[id]);
    const r=await client.query("DELETE FROM whatsapp_etiquetas WHERE id=$1 RETURNING id",[id]);
    await client.query("COMMIT");
    if(!r.rows[0])return Response.json({ok:false,erro:"Etiqueta não encontrada."},{status:404});
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:"Não foi possível apagar a etiqueta."},{status:500});
  }finally{
    client.release();
  }
}
