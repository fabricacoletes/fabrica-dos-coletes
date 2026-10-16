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

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='3s'");
    const atual=await client.query(
      "SELECT valor,COALESCE(valor_pago,0) AS valor_pago FROM contas_pagar WHERE id=$1 FOR UPDATE",
      [id]
    );
    if(!atual.rowCount){await rollback(client);return Response.json({ok:false,erro:"Conta não encontrada."},{status:404});}
    const pago=Number(atual.rows[0].valor_pago);
    const historico=Number((await client.query(
      "SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos_contas_pagar WHERE conta_pagar_id=$1",
      [id]
    )).rows[0].total);
    if(!Number.isFinite(pago)||!Number.isFinite(historico)||Math.abs(pago-historico)>0.005){
      await rollback(client);
      return Response.json({ok:false,erro:"Saldo divergente do histórico de pagamentos. A edição foi bloqueada."},{status:409});
    }
    if(valor+0.005<pago){
      await rollback(client);
      return Response.json({ok:false,erro:"O valor total não pode ser menor que o valor já pago."},{status:409});
    }
    const status=pago<=0?"PENDENTE":pago+0.005>=valor?"PAGO":"PARCIAL";
    await client.query(
      `UPDATE contas_pagar SET
        fornecedor_id=$1, descricao=$2, valor=$3, vencimento=$4,
        status=$5, observacoes=$6, atualizado_em=now()
       WHERE id=$7`,
      [body.fornecedor_id||null,descricao,valor,body.vencimento||null,status,body.observacoes||null,id]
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
      "SELECT COALESCE(valor_pago,0) AS valor_pago FROM contas_pagar WHERE id=$1 FOR UPDATE",
      [id]
    );
    if(!atual.rowCount){await rollback(client);return Response.json({ok:false,erro:"Conta não encontrada."},{status:404});}
    const h=await client.query(
      "SELECT count(*)::int AS quantidade,COALESCE(SUM(valor),0) AS total FROM pagamentos_contas_pagar WHERE conta_pagar_id=$1",
      [id]
    );
    const pago=Number(atual.rows[0].valor_pago),total=Number(h.rows[0].total);
    if(h.rows[0].quantidade>0||pago>0){
      if(Math.abs(pago-total)>0.005){await rollback(client);return Response.json({ok:false,erro:"Saldo divergente do histórico de pagamentos. A exclusão foi bloqueada."},{status:409});}
      await rollback(client);
      return Response.json({ok:false,erro:"Esta conta possui pagamentos registrados e não pode ser excluída."},{status:409});
    }
    await client.query("DELETE FROM contas_pagar WHERE id=$1",[id]);
    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await rollback(client);
    return Response.json({ok:false,erro:error?.code==="55P03"?"A conta está sendo alterada por outra operação. Tente novamente.":error?.message??"Não foi possível excluir a conta."},{status:error?.code==="55P03"?409:400});
  }finally{client.release();}
}
