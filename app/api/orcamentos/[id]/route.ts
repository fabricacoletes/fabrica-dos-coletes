import {statusOrcamentoNormalizado,sincronizarEtiquetaOrcamento} from "@/lib/quote-status-sync";
import {calcularDescontoOrcamento} from "@/lib/quote-discount";
import {ensureQuoteDiscountSchema} from "@/lib/ensure-quote-discount-schema";
import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull } from "@/lib/commercial-name";

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureQuoteDiscountSchema();
  const {id}=await context.params;
  const [p,itens]=await Promise.all([
    db.query(`
      SELECT p.id,p.numero,p.fase,p.cliente_id,p.vendedor_id,p.equipe_empresa,
             p.prazo_dias_uteis,CASE WHEN p.fase='ORCAMENTO' THEN (CASE WHEN EXISTS(SELECT 1 FROM whatsapp_threads wt JOIN whatsapp_thread_etiquetas wte ON wte.thread_id=wt.id JOIN whatsapp_etiquetas we ON we.id=wte.etiqueta_id WHERE wt.processo_id=p.id AND we.nome='AGUARDANDO PAGAMENTO' AND we.ativo=true) THEN 'AGUARDANDO_CLIENTE' WHEN p.status IN ('AGUARDANDO_CLIENTE','AGUARDANDO_PAGAMENTO') THEN 'AGUARDANDO_CLIENTE' ELSE 'EM_NEGOCIACAO' END) ELSE p.status END AS status,p.observacoes,p.valor_total,p.desconto_total,p.desconto_tipo,p.desconto_valor,
             c.nome AS cliente_nome,c.whatsapp AS cliente_whatsapp,
             v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id AND ${vendedorComercialSql('v')}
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

  await ensureQuoteDiscountSchema();
  const {id}=await context.params;
  const body=await request.json().catch(()=>null);
  const itens=Array.isArray(body?.itens)?body.itens:[];
  const fase=String(body?.fase??"ORCAMENTO").toUpperCase();

  if(!["ORCAMENTO","VENDA"].includes(fase)){
    return Response.json({ok:false,erro:"Fase inválida."},{status:400});
  }
  if(!body?.cliente_id)return Response.json({ok:false,erro:"Selecione o cliente."},{status:400});
  const clienteNome=String(body?.cliente_nome??"").trim();
  if(Object.prototype.hasOwnProperty.call(body,"cliente_nome")&&!clienteNome){
    return Response.json({ok:false,erro:"Informe o nome do cliente."},{status:400});
  }
  if(!body?.vendedor_id)return Response.json({ok:false,erro:"Selecione o vendedor."},{status:400});
  if(!itens.length)return Response.json({ok:false,erro:"Adicione pelo menos um produto."},{status:400});

  const prazoInformado=body.prazo_dias_uteis;
  const prazoDias=prazoInformado==null||prazoInformado===""?10:Number(prazoInformado);
  if(!Number.isInteger(prazoDias)||prazoDias<1||prazoDias>365)return Response.json({ok:false,erro:"Informe um prazo de 1 a 365 dias úteis."},{status:400});

  const client=await db.connect();
  try{
    await client.query("BEGIN");

    const atual=await client.query(
      "SELECT fase,status,numero FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0])throw new Error("Orçamento não encontrado.");

    const calculo=calcularDescontoOrcamento(itens,body.desconto_tipo||"VALOR",body.desconto_valor??body.desconto_total??0);
    const total=calculo.total,normalizados=calculo.itens;

    const statusInformado=String(body?.status||(
      fase==="VENDA"?"LAYOUT_APROVACAO":"EM_NEGOCIACAO"
    )).toUpperCase();

    const status=fase==="ORCAMENTO"?statusOrcamentoNormalizado(statusInformado):statusInformado;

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
        desconto_tipo=$11,
        desconto_valor=$12,
        data_fechamento=CASE WHEN $1='VENDA' THEN COALESCE(data_fechamento,now()) ELSE NULL END,
        atualizado_em=now()
      WHERE id=$10
    `,[
      fase,
      body.cliente_id,
      body.vendedor_id,
      nomeOuNull(body.equipe_empresa),
      prazoDias,
      status,
      body.observacoes||null,
      total,
      calculo.desconto,
      id,calculo.tipo,calculo.valor
    ]);

    if(clienteNome){
      await client.query(
        "UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2 AND ativo=true",
        [clienteNome,body.cliente_id]
      );
    }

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

    if(fase==="ORCAMENTO")await sincronizarEtiquetaOrcamento(client,id,status);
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
  const temVendedor=Object.prototype.hasOwnProperty.call(body,"vendedor_id");
  const temStatus=Object.prototype.hasOwnProperty.call(body,"status");

  if(!temVendedor&&!temStatus){
    return Response.json({ok:false,erro:"Nenhuma alteração informada."},{status:400});
  }

  const vendedorId=temVendedor?(body.vendedor_id||null):undefined;
  const status=temStatus?String(body.status||"").toUpperCase():undefined;
  const statusPermitidos=["AGUARDANDO_CLIENTE","EM_NEGOCIACAO"];

  if(temStatus&&!statusPermitidos.includes(status!)){
    return Response.json({ok:false,erro:"Status de orçamento inválido."},{status:400});
  }

  if(temVendedor&&vendedorId){
    const vendedor=await db.query(
      `SELECT id FROM vendedores WHERE id=$1 AND ativo=true AND ${vendedorComercialSql()} LIMIT 1`,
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
      "SELECT vendedor_id,status,numero FROM processos WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0]){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});
    }

    const novoVendedor=temVendedor?vendedorId:atual.rows[0].vendedor_id;
    const novoStatus=temStatus?status:atual.rows[0].status;

    await client.query(
      "UPDATE processos SET vendedor_id=$1,status=$2,atualizado_em=now() WHERE id=$3",
      [novoVendedor,novoStatus,id]
    );

    await client.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
      VALUES ($1,'EDICAO',$2,$3,$4,$5)
    `,[
      id,
      temVendedor&&temStatus?"Vendedor e status do orçamento alterados":temVendedor?"Vendedor do orçamento alterado":"Status do orçamento alterado",
      session.userId,
      {vendedor_id:atual.rows[0].vendedor_id,status:atual.rows[0].status},
      {vendedor_id:novoVendedor,status:novoStatus}
    ]);

    if(temStatus)await sincronizarEtiquetaOrcamento(client,id,novoStatus);
    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível atualizar o orçamento."},{status:400});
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

