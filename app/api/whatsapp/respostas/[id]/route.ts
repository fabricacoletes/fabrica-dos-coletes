import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappAutomationSchema();

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));
  const comando=String(body.comando??"").trim().toLowerCase();
  const nome=String(body.nome??"").trim();
  const texto=String(body.texto??"").trim();
  const gatilhos=Array.isArray(body.gatilhos)?body.gatilhos.map((x:any)=>String(x).trim()).filter(Boolean):[];
  if(!comando.startsWith("/")||!nome||!texto)return Response.json({ok:false,erro:"Comando, nome e texto são obrigatórios."},{status:400});

  try{
    const r=await db.query(`
      UPDATE whatsapp_respostas_automaticas
      SET comando=$1,nome=$2,gatilhos=$3,texto=$4,automatico=$5,ativo=$6,atualizado_em=now()
      WHERE id=$7
      RETURNING *
    `,[comando,nome,gatilhos,texto,body.automatico!==false,body.ativo!==false,id]);
    if(!r.rowCount)return Response.json({ok:false,erro:"Comando não encontrado."},{status:404});
    return Response.json({ok:true,resposta:r.rows[0]});
  }catch(error:any){
    return Response.json({ok:false,erro:error?.code==="23505"?"Já existe outro comando com esse nome.":error?.message??"Não foi possível salvar."},{status:400});
  }
}

export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappAutomationSchema();
  const {id}=await context.params;
  await db.query("UPDATE whatsapp_respostas_automaticas SET ativo=false,atualizado_em=now() WHERE id=$1",[id]);
  return Response.json({ok:true});
}
