import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { notificarMaterialEmLoja } from "@/lib/material-em-loja-notification";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { alterarEtapaPedido } from "@/lib/order-stage-sync";

export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureProcessLifecycleSchema();
  const {id}=await context.params;
  const body=await request.json().catch(()=>null);
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const resultado=await alterarEtapaPedido(client,id,body?.status,session.userId,{
      autorizar_entrega_saldo:body?.autorizar_entrega_saldo===true,
      motivo_entrega_saldo:body?.motivo_entrega_saldo,
      data_cobranca:body?.data_cobranca,
      iniciarLayout:true,
      liberacao_financeira_manual:body?.liberacao_financeira_manual===true,
      liberacao_financeira_motivo:body?.liberacao_financeira_motivo
    });
    await client.query("COMMIT");
    const aviso=resultado.avisoMaterial?await notificarMaterialEmLoja(id,session.userId,session.nome).catch((e:any)=>({ok:false,error:e?.message||"Falha no aviso."})):null;
    return Response.json({ok:true,status:resultado.status,aviso_retirada:aviso});
  }catch(e:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:e?.message||"Não foi possível alterar o status."},{status:400});
  }finally{client.release();}
}
