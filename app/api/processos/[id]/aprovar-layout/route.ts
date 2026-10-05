import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { calcularDataPrevistaEntrega } from "@/lib/prazo";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";

export async function POST(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureProcessLifecycleSchema();

  const {id}=await context.params;
  const client=await db.connect();

  try{
    await client.query("BEGIN");

    const result=await client.query(
      `SELECT id,numero,fase,status,prazo_dias_uteis,data_aprovacao_layout
         FROM processos
        WHERE id=$1
        FOR UPDATE`,
      [id]
    );

    if(!result.rowCount)throw new Error("Pedido não encontrado.");

    const processo=result.rows[0];

    if(processo.fase!=="VENDA")throw new Error("Somente vendas podem ter layout aprovado.");
    if(processo.status==="CANCELADA")throw new Error("Pedido cancelado não pode ter layout aprovado.");

    if(processo.data_aprovacao_layout){
      return Response.json({
        ok:true,
        ja_aprovado:true,
        data_aprovacao_layout:processo.data_aprovacao_layout
      });
    }

    const agora=new Date();
    const prazo=Number(processo.prazo_dias_uteis??7);
    const entrega=calcularDataPrevistaEntrega(agora,prazo);

    await client.query(
      `UPDATE processos
          SET data_aprovacao_layout=$1,
              layout_aprovado_por=$2,
              data_prevista_entrega=$3,
              atualizado_em=now()
        WHERE id=$4`,
      [agora,session.userId,entrega,id]
    );

    await client.query(
      `INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
       VALUES ($1,'APROVACAO_LAYOUT',$2,$3,$4)`,
      [
        id,
        "Layout aprovado. Prazo de entrega iniciado a partir da aprovação do layout.",
        session.userId,
        {
          data_aprovacao_layout:agora.toISOString(),
          prazo_dias_uteis:prazo,
          data_prevista_entrega:entrega
        }
      ]
    );

    const eventoExistente=await client.query(
      `SELECT id FROM eventos_calendario
        WHERE processo_id=$1 AND origem='ENTREGA_AUTOMATICA'
        ORDER BY criado_em DESC
        LIMIT 1`,
      [id]
    );

    if(eventoExistente.rowCount){
      await client.query(
        `UPDATE eventos_calendario
            SET titulo=$1,tipo='ENTREGA',data_inicio=$2,data_fim=NULL,
                descricao=$3,origem='ENTREGA_AUTOMATICA',concluido=false,ativo=true,atualizado_em=now()
          WHERE id=$4`,
        [
          `Entrega Pedido #${processo.numero}`,
          entrega,
          `Entrega prevista do pedido #${processo.numero}, calculada após aprovação do layout.`,
          eventoExistente.rows[0].id
        ]
      );
    }else{
      await client.query(
        `INSERT INTO eventos_calendario
          (titulo,tipo,data_inicio,data_fim,descricao,processo_id,origem,concluido,ativo)
         VALUES ($1,'ENTREGA',$2,NULL,$3,$4,'ENTREGA_AUTOMATICA',false,true)`,
        [
          `Entrega Pedido #${processo.numero}`,
          entrega,
          `Entrega prevista do pedido #${processo.numero}, calculada após aprovação do layout.`,
          id
        ]
      );
    }

    await client.query("COMMIT");

    return Response.json({
      ok:true,
      data_aprovacao_layout:agora,
      data_prevista_entrega:entrega
    });
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível aprovar o layout."},{status:400});
  }finally{
    client.release();
  }
}
