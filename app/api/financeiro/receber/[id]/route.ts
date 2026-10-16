import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

async function rollback(client:any){ await client.query("ROLLBACK").catch(()=>{}); }

export async function PUT(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  await ensureFinanceSchema();

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const descricao = String(body?.descricao ?? "").trim();
  const valor = Number(body?.valor);

  if (!descricao || !Number.isFinite(valor) || valor <= 0 || Math.abs(valor*100-Math.round(valor*100))>0.000001) {
    return Response.json({ ok:false, erro:"Descrição e valor são obrigatórios, com no máximo duas casas decimais." }, { status:400 });
  }
  if (!body?.cliente_id && !String(body?.cliente_nome_manual ?? "").trim()) {
    return Response.json({ok:false,erro:"Informe o cliente."},{status:400});
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='3s'");
    const atual=await client.query(
      "SELECT valor,COALESCE(valor_pago,0) AS valor_pago FROM contas_receber WHERE id=$1 AND COALESCE(origem,'MANUAL')='MANUAL' FOR UPDATE",
      [id]
    );
    if(!atual.rowCount){await rollback(client);return Response.json({ok:false,erro:"Conta manual não encontrada."},{status:404});}
    const recebido=Number(atual.rows[0].valor_pago);
    const historico=Number((await client.query(
      "SELECT COALESCE(SUM(valor),0) AS total FROM recebimentos_manuais WHERE conta_receber_id=$1",
      [id]
    )).rows[0].total);
    if(!Number.isFinite(recebido)||!Number.isFinite(historico)||Math.abs(recebido-historico)>0.005){
      await rollback(client);
      return Response.json({ok:false,erro:"Saldo divergente do histórico de recebimentos. A edição foi bloqueada."},{status:409});
    }
    if(valor+0.005<recebido){
      await rollback(client);
      return Response.json({ok:false,erro:"O valor total não pode ser menor que o valor já recebido."},{status:409});
    }
    const status=recebido<=0?"PENDENTE":recebido+0.005>=valor?"PAGO":"PARCIAL";
    await client.query(
      `UPDATE contas_receber SET
        cliente_id=$1, cliente_nome_manual=$2, descricao=$3, valor=$4,
        vencimento=$5, status=$6, observacoes=$7, atualizado_em=now()
       WHERE id=$8 AND COALESCE(origem,'MANUAL')='MANUAL'`,
      [
        body.cliente_id||null,
        body.cliente_id?null:String(body.cliente_nome_manual??"").trim()||null,
        descricao,valor,body.vencimento||null,status,body.observacoes||null,id
      ]
    );
    await client.query("COMMIT");
    return Response.json({ok:true,status});
  }catch(error:any){
    await rollback(client);
    return Response.json({ok:false,erro:error?.code==="55P03"?"A conta está sendo alterada por outra operação. Tente novamente.":error?.message??"Não foi possível editar a conta."},{status:error?.code==="55P03"?409:400});
  }finally{client.release();}
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  await ensureFinanceSchema();

  const { id } = await context.params;
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='3s'");
    const atual=await client.query(
      "SELECT COALESCE(valor_pago,0) AS valor_pago FROM contas_receber WHERE id=$1 AND COALESCE(origem,'MANUAL')='MANUAL' FOR UPDATE",
      [id]
    );
    if(!atual.rowCount){await rollback(client);return Response.json({ok:false,erro:"Conta manual não encontrada."},{status:404});}
    const h=await client.query(
      "SELECT count(*)::int AS quantidade,COALESCE(SUM(valor),0) AS total FROM recebimentos_manuais WHERE conta_receber_id=$1",
      [id]
    );
    const recebido=Number(atual.rows[0].valor_pago),total=Number(h.rows[0].total);
    if(h.rows[0].quantidade>0||recebido>0){
      if(Math.abs(recebido-total)>0.005){await rollback(client);return Response.json({ok:false,erro:"Saldo divergente do histórico de recebimentos. A exclusão foi bloqueada."},{status:409});}
      await rollback(client);
      return Response.json({ok:false,erro:"Esta conta possui recebimentos registrados e não pode ser excluída."},{status:409});
    }
    await client.query("DELETE FROM contas_receber WHERE id=$1 AND COALESCE(origem,'MANUAL')='MANUAL'",[id]);
    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await rollback(client);
    return Response.json({ok:false,erro:error?.code==="55P03"?"A conta está sendo alterada por outra operação. Tente novamente.":error?.message??"Não foi possível excluir a conta."},{status:error?.code==="55P03"?409:400});
  }finally{client.release();}
}
