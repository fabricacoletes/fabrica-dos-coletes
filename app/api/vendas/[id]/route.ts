import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull } from "@/lib/commercial-name";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { iniciarProducaoProcesso } from "@/lib/production-start";

const STATUS_VENDA=["LAYOUT_APROVACAO","PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE","CANCELADA"];

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureProcessLifecycleSchema();

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if(!body)return Response.json({ok:false,erro:"Dados inválidos."},{status:400});

  const temVendedor=Object.prototype.hasOwnProperty.call(body,"vendedor_id");
  const temEquipe=Object.prototype.hasOwnProperty.call(body,"equipe_empresa");
  const temStatus=Object.prototype.hasOwnProperty.call(body,"status");
  if(!temVendedor&&!temEquipe&&!temStatus)return Response.json({ok:false,erro:"Nenhuma alteração informada."},{status:400});

  const vendedorId=temVendedor?(body.vendedor_id?String(body.vendedor_id):null):undefined;
  const equipe=temEquipe?nomeOuNull(body.equipe_empresa):undefined;
  const status=temStatus?String(body.status||"").toUpperCase():undefined;

  if(temStatus&&!STATUS_VENDA.includes(status!)){
    return Response.json({ok:false,erro:"Status de venda inválido."},{status:400});
  }

  if(temVendedor&&vendedorId){
    const vendedor=await db.query("SELECT id FROM vendedores WHERE id=$1 AND ativo=true LIMIT 1",[vendedorId]);
    if(!vendedor.rowCount)return Response.json({ok:false,erro:"Vendedor inválido ou inativo."},{status:400});
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const atual=await client.query(
      "SELECT vendedor_id,equipe_empresa,status,numero FROM processos WHERE id=$1 AND fase='VENDA' AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rowCount){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Venda não encontrada."},{status:404});
    }

    const novoVendedor=temVendedor?vendedorId:atual.rows[0].vendedor_id;
    const novaEquipe=temEquipe?equipe:atual.rows[0].equipe_empresa;
    const novoStatus=temStatus?status:atual.rows[0].status;

    if(novoStatus==="PRENSA"){
      await client.query(
        "UPDATE processos SET vendedor_id=$1,equipe_empresa=$2,atualizado_em=now() WHERE id=$3",
        [novoVendedor,novaEquipe,id]
      );
      await iniciarProducaoProcesso(client,id,session.userId);
    }else{
      await client.query(
        "UPDATE processos SET vendedor_id=$1,equipe_empresa=$2,status=$3,atualizado_em=now() WHERE id=$4",
        [novoVendedor,novaEquipe,novoStatus,id]
      );
    }

    await client.query(
      `INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
       VALUES ($1,'EDICAO','Venda editada',$2,$3,$4)`,
      [
        id,session.userId,
        {vendedor_id:atual.rows[0].vendedor_id,equipe_empresa:atual.rows[0].equipe_empresa,status:atual.rows[0].status},
        {vendedor_id:novoVendedor,equipe_empresa:novaEquipe,status:novoStatus}
      ]
    );

    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível editar a venda."},{status:400});
  }finally{
    client.release();
  }
}
