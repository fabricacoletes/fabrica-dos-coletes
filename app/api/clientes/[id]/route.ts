import {db} from "@/lib/db";
import {ensureClientPhotoSchema} from "@/lib/ensure-client-photo-schema";
import {ensureClientCadastroSchema,camposCadastroCliente} from "@/lib/client-cadastro";

export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params,body=await request.json().catch(()=>null);
 if(!body?.nome?.trim())return Response.json({ok:false,erro:"Nome é obrigatório."},{status:400});
 await Promise.all([ensureClientPhotoSchema(),ensureClientCadastroSchema()]);
 const campos=camposCadastroCliente(body),nomes=Object.keys(campos);
 const result=await db.query(
  `UPDATE clientes SET ${nomes.map((nome,i)=>nome+"=$"+(i+1)).join(",")},atualizado_em=now() WHERE id=$${nomes.length+1} RETURNING id`,
  [...Object.values(campos),id]
 );
 if(!result.rowCount)return Response.json({ok:false,erro:"Cliente não encontrado."},{status:404});
 return Response.json({ok:true});
}
export async function PATCH(request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params,body=await request.json().catch(()=>null);
 if(!body||Object.prototype.hasOwnProperty.call(body,"vendedor_padrao_id"))return Response.json({ok:false,erro:"Vendedor não é definido no cadastro de clientes."},{status:400});
 if(typeof body.ativo!=="boolean")return Response.json({ok:false,erro:"Informe o status do cliente."},{status:400});
 await ensureClientCadastroSchema();
 const result=await db.query("UPDATE clientes SET ativo=$1,atualizado_em=now() WHERE id=$2 RETURNING id",[body.ativo,id]);
 if(!result.rowCount)return Response.json({ok:false,erro:"Cliente não encontrado."},{status:404});
 return Response.json({ok:true});
}
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  const linked = await db.query(
    "SELECT count(*)::int AS total FROM processos WHERE cliente_id=$1",
    [id]
  );

  if (linked.rows[0].total > 0) {
    return Response.json(
      { ok: false, erro: "Este cliente possui orçamento ou venda vinculada e não pode ser excluído." },
      { status: 409 }
    );
  }

  await db.query("DELETE FROM clientes WHERE id=$1", [id]);
  return Response.json({ ok: true });
}
