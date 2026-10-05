import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const [p,itens]=await Promise.all([
    db.query(`
      SELECT p.id,p.numero,p.fase,p.cliente_id,p.vendedor_id,p.equipe_empresa,
             p.prazo_dias_uteis,p.status,p.observacoes,p.valor_total,p.desconto_total,
             c.nome AS cliente_nome,c.whatsapp AS cliente_whatsapp,
             v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
      WHERE p.id=$1 AND p.ativo=true
      LIMIT 1
    `,[id]),
    db.query(`
      SELECT id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal
      FROM processo_itens
      WHERE processo_id=$1
      ORDER BY id
    `,[id])
  ]);

  if(!p.rows[0])return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});
  return Response.json({ok:true,orcamento:{...p.rows[0],itens:itens.rows}});
}

export async function PUT(
  request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const body=await request.json().catch(()=>null);
  const itens=Array.isArray(body?.itens)?body.itens:[];
  const fase=String(body?.fase??"ORCAMENTO").toUpperCase();

  if(!["ORCAMENTO","VENDA"].includes(fase)){
    return Response.json({ok:false,erro:"Fase inválida."},{status:400});
  }
  if(!body?.cliente_id)return Response.json({ok:false,erro:"Selecione o cliente."},{status:400});
  if(!body?.vendedor_id)return Response.json({ok:false,erro:"Selecione o vendedor."},{status:400});
  if(!itens.length)return Response.json({ok:false,erro:"Adicione pelo menos um produto."},{status:400});

  const client=await db.connect();
  try{
    await client.query("BEGIN");

    const atual=await client.query(
      "SELECT fase,status,numero FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0])throw new Error("Orçamento não encontrado.");

    let total=0;
    const normalizados=itens.map((item:any)=>{
      const quantidade=Number(item.quantidade);
      const valorUnitario=Number(item.valor_unitario);
      const desconto=Number(item.desconto||0);
      if(!Number.isFinite(quantidade)||quantidade<=0)throw new Error("Quantidade inválida.");
      if(!Number.isFinite(valorUnitario)||valorUnitario<0)throw new Error("Valor unitário inválido.");
      if(!Number.isFinite(desconto)||desconto<0)throw new Error("Desconto inválido.");
      const subtotal=Math.max(0,quantidade*valorUnitario-desconto);
      total+=subtotal;
      return {
        produto_id:item.produto_id||null,
        descricao:item.descricao||null,
        quantidade,
        valor_unitario:valorUnitario,
        desconto,
        subtotal
      };
    });

    const status=String(body?.status||(
      fase==="VENDA"?"LAYOUT_APROVACAO":"EM_ABERTO"
    )).toUpperCase();

    await client.query(`
      UPDATE processos SET
        fase=$1,
        cliente_id=$2,
        vendedor_id=$3,
        equipe_empresa=$4,
        prazo_dias_uteis=$5,
        status=$6,
        observacoes=$7,
        valor_total=$8,
        desconto_total=$9,
        data_fechamento=CASE WHEN $1='VENDA' THEN COALESCE(data_fechamento,now()) ELSE NULL END,
        atualizado_em=now()
      WHERE id=$10
    `,[
      fase,
      body.cliente_id,
      body.vendedor_id,
      body.equipe_empresa||null,
      Number(body.prazo_dias_uteis||0)||null,
      status,
      body.observacoes||null,
      total,
      Number(body.desconto_total||0)||0,
      id
    ]);

    await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[id]);
    for(const item of normalizados){
      await client.query(`
        INSERT INTO processo_itens
          (processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      `,[id,item.produto_id,item.descricao,item.quantidade,item.valor_unitario,item.desconto,item.subtotal]);
    }

    await client.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
      VALUES ($1,'EDICAO','Solicitação editada',$2,$3,$4)
    `,[
      id,
      session.userId,
      {fase:atual.rows[0].fase,status:atual.rows[0].status},
      {fase,status}
    ]);

    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível editar o orçamento."},{status:400});
  }finally{
    client.release();
  }
}

export async function PATCH(
  request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));

  if(!Object.prototype.hasOwnProperty.call(body,"vendedor_id")){
    return Response.json({ok:false,erro:"Nenhuma alteração informada."},{status:400});
  }

  const vendedorId=body.vendedor_id||null;

  if(vendedorId){
    const vendedor=await db.query(
      "SELECT id FROM vendedores WHERE id=$1 AND ativo=true LIMIT 1",
      [vendedorId]
    );
    if(!vendedor.rowCount){
      return Response.json({ok:false,erro:"Vendedor inválido ou inativo."},{status:400});
    }
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const atual=await client.query(
      "SELECT vendedor_id,numero FROM processos WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0]){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});
    }

    await client.query(
      "UPDATE processos SET vendedor_id=$1,atualizado_em=now() WHERE id=$2",
      [vendedorId,id]
    );

    await client.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
      VALUES ($1,'EDICAO','Vendedor do orçamento alterado',$2,$3,$4)
    `,[
      id,
      session.userId,
      {vendedor_id:atual.rows[0].vendedor_id},
      {vendedor_id:vendedorId}
    ]);

    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível trocar o vendedor."},{status:400});
  }finally{
    client.release();
  }
}

export async function DELETE(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const atual=await client.query(
      "SELECT numero,fase FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0])throw new Error("Solicitação não encontrada.");

    await client.query("UPDATE whatsapp_threads SET processo_id=NULL WHERE processo_id=$1",[id]);
    await client.query(`
      UPDATE processos
      SET ativo=false,atualizado_em=now()
      WHERE id=$1
    `,[id]);

    await client.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
      VALUES ($1,'EXCLUSAO','Solicitação excluída',$2,$3,$4)
    `,[
      id,
      session.userId,
      {ativo:true,fase:atual.rows[0].fase},
      {ativo:false}
    ]);

    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível excluir a solicitação."},{status:400});
  }finally{
    client.release();
  }
}
