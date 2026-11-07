import {salvarCompromisso} from "@/lib/calendar-event-save";
import {notificarMaterialEmLoja} from "@/lib/material-em-loja-notification";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function PUT(request: Request, context: { params: Promise<{ id:string }> }) {
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  try{
    const resultado=await salvarCompromisso(await request.json(),session.userId,(await context.params).id);
    const aviso=resultado.avisoMaterial?await notificarMaterialEmLoja(resultado.processo_id!,session.userId,session.nome).catch(()=>({ok:false})):null;
    return Response.json({...resultado,aviso_retirada:aviso});
  }catch(e:any){return Response.json({ok:false,erro:e.message||"Não foi possível salvar o compromisso."},{status:e.status||400});}
}

export async function DELETE(_request: Request, context: { params: Promise<{ id:string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;
  await db.query("UPDATE eventos_calendario SET ativo=false, atualizado_em=now() WHERE id=$1", [id]);
  return Response.json({ ok:true });
}


