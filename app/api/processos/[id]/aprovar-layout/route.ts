import {falharRespostaFixture} from "@/lib/homologacao-response-fault";
import {aguardarFixtureModal} from "@/lib/homologacao-modal-delay";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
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
      `SELECT id,numero,fase,status,data_aprovacao_layout
         FROM processos
        WHERE id=$1 AND ativo=true
        FOR UPDATE`,
      [id]
    );

    if(!result.rowCount)throw new Error("Pedido não encontrado.");
    const processo=result.rows[0];

    if(processo.fase!=="VENDA")throw new Error("Somente vendas podem ter layout aprovado.");
    if(processo.status==="CANCELADA")throw new Error("Pedido cancelado não pode ter layout aprovado.");

    if(processo.data_aprovacao_layout){
      await client.query("COMMIT");
      return Response.json({
        ok:true,
        ja_aprovado:true,
        data_aprovacao_layout:processo.data_aprovacao_layout
      });
    }

    const agora=new Date();

    await client.query(
      `UPDATE processos
          SET data_aprovacao_layout=$1,
              layout_aprovado_por=$2,
              atualizado_em=now()
        WHERE id=$3`,
      [agora,session.userId,id]
    );

    await client.query(
      `INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
       VALUES ($1,'APROVACAO_LAYOUT',$2,$3,$4)`,
      [
        id,
        "Layout aprovado. O prazo de entrega começará quando o pedido entrar em produção.",
        session.userId,
        {data_aprovacao_layout:agora.toISOString()}
      ]
    );

    await client.query("COMMIT");

    if(await falharRespostaFixture(id,session.userId,"APROVACAO").catch(()=>false))return Response.json({ok:false,erro:"Resposta POST fictícia UI54 incerta; recarregue sem repetir a operação."},{status:503});
    await aguardarFixtureModal(id,session.userId);
    return Response.json({
      ok:true,
      data_aprovacao_layout:agora
    });
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível aprovar o layout."},{status:400});
  }finally{
    client.release();
  }
}

