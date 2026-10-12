import {readQuoteBody,QuoteBodyTooLarge} from "@/lib/quote-body";
import {readQuoteSnapshot} from "@/lib/quote-snapshot";
import {quoteTotal} from "@/lib/quote-total";
import {parseQuoteInput} from "@/lib/quote-input";
import {clienteIdValido} from "@/lib/client-validation";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull } from "@/lib/commercial-name";

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  if(!clienteIdValido(id))return Response.json({ok:false,erro:"Identificador de orçamento inválido."},{status:400});
  let snapshot;
  try{snapshot=await readQuoteSnapshot(db,async client=>await Promise.all([
    client.query(`
      SELECT md5(to_jsonb(p)::text) AS versao,p.id,p.numero,p.fase,p.cliente_id,p.vendedor_id,p.equipe_empresa,
             p.prazo_dias_uteis,p.status,p.observacoes,p.valor_total,p.desconto_total,
             c.nome AS cliente_nome,c.whatsapp AS cliente_whatsapp,
             v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
      WHERE p.id=$1 AND p.ativo=true
      LIMIT 1
    `,[id]),
    client.query(`
      SELECT id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal
      FROM processo_itens
      WHERE processo_id=$1
      ORDER BY id
    `,[id])
  ]));}
  catch{return Response.json({ok:false,erro:"Não foi possível carregar o orçamento. Tente novamente."},{status:503})}
  const [p,itens]=snapshot;

  if(!p.rows[0])return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});
  const o=p.rows[0];
  if(o.fase==="ORCAMENTO"&&Number(o.desconto_total||0)>0){
    try{
      const sum=itens.rows.reduce((s:number,i:any)=>s+Math.round(Number(i.subtotal)*100),0)/100;
      const totals=quoteTotal(o.valor_total,sum,o.desconto_total);
      return Response.json({ok:true,orcamento:{...o,valor_total:totals.liquido,total_legado:totals.legado,itens:itens.rows}});
    }catch{return Response.json({ok:false,erro:"Total do orçamento diverge dos itens. Revise os valores."},{status:409})}
  }
  return Response.json({ok:true,orcamento:{...o,itens:itens.rows}});
}

export async function PUT(
  request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  if(!clienteIdValido(id))return Response.json({ok:false,erro:"Identificador de orçamento inválido."},{status:400});
  let body:any;
  try{body=await readQuoteBody(request)}catch(e){return Response.json({ok:false,erro:e instanceof QuoteBodyTooLarge?e.message:"Dados do orçamento inválidos."},{status:e instanceof QuoteBodyTooLarge?413:400})}
  if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,erro:"Dados do orçamento inválidos."},{status:400});
  if(body.fase!==undefined&&typeof body.fase!=="string")return Response.json({ok:false,erro:"Fase inválida."},{status:400});
  if(body.status!==undefined&&typeof body.status!=="string")return Response.json({ok:false,erro:"Status de orçamento inválido."},{status:400});
  const itens=Array.isArray(body?.itens)?body.itens:[];
  const fase=String(body?.fase??"ORCAMENTO").toUpperCase();

  if(!["ORCAMENTO","VENDA"].includes(fase)){
    return Response.json({ok:false,erro:"Fase inválida."},{status:400});
  }
  if(fase==="VENDA")return Response.json({ok:false,erro:"Use Aprovar para converter o orçamento em venda."},{status:409});
  if(typeof body.cliente_id!=="string"||!clienteIdValido(body.cliente_id))return Response.json({ok:false,erro:"Selecione o cliente."},{status:400});
  if(body.cliente_nome!==undefined&&typeof body.cliente_nome!=="string")return Response.json({ok:false,erro:"Informe um nome de cliente válido."},{status:400});
  const clienteNome=(body.cliente_nome??"").trim();
  if(Object.prototype.hasOwnProperty.call(body,"cliente_nome")&&!clienteNome){
    return Response.json({ok:false,erro:"Informe o nome do cliente."},{status:400});
  }
  if(typeof body.vendedor_id!=="string"||!clienteIdValido(body.vendedor_id))return Response.json({ok:false,erro:"Selecione o vendedor."},{status:400});
  if(!itens.length)return Response.json({ok:false,erro:"Adicione pelo menos um produto."},{status:400});
  let parsed;
  try{parsed=parseQuoteInput(body)}catch(e){return Response.json({ok:false,erro:(e as Error).message},{status:400})}

  if(typeof body.versao!=="string"||!/^[a-f0-9]{32}$/.test(body.versao))return Response.json({ok:false,erro:"Recarregue o orçamento antes de salvar. Versão obrigatória ou inválida."},{status:400});
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='3s'");

    const atual=await client.query(
      "SELECT fase,status,numero,md5(to_jsonb(processos)::text) AS versao FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0]){await client.query("ROLLBACK");return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});}
    if(atual.rows[0].fase!=="ORCAMENTO"){await client.query("ROLLBACK");return Response.json({ok:false,erro:"Este registro já é uma venda. Atualize a lista e use o editor de Vendas."},{status:409});}

    if(body.versao!==atual.rows[0].versao){
      await client.query("ROLLBACK");return Response.json({ok:false,erro:"Este orçamento foi alterado por outro operador. Feche e reabra a edição para carregar os dados atuais."},{status:409});
    }
    const total=parsed.total,normalizados=parsed.itens;

    const status=String(body.status||atual.rows[0].status).toUpperCase();
    if(!["EM_ABERTO","PROPOSTA_ENVIADA","AGUARDANDO_CLIENTE","EM_NEGOCIACAO"].includes(status)){
      await client.query("ROLLBACK");return Response.json({ok:false,erro:"Status de orçamento inválido."},{status:400});
    }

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
      nomeOuNull(parsed.equipe_empresa),
      parsed.prazo_dias_uteis,
      status,
      parsed.observacoes,
      total,
      parsed.desconto_total,
      id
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

    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return quoteWriteFailure(error,"Não foi possível editar o orçamento.");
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
  if(!clienteIdValido(id))return Response.json({ok:false,erro:"Identificador de orçamento inválido."},{status:400});
  let body:any;
  try{body=await readQuoteBody(request)}catch(e){return Response.json({ok:false,erro:e instanceof QuoteBodyTooLarge?e.message:"Dados do orçamento inválidos."},{status:e instanceof QuoteBodyTooLarge?413:400})}

  if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,erro:"Dados do orçamento inválidos."},{status:400});
  if(typeof body.versao!=="string"||!/^[a-f0-9]{32}$/.test(body.versao))return Response.json({ok:false,erro:"Recarregue a lista antes de atualizar. Versão obrigatória ou inválida."},{status:400});
  if(Object.keys(body).some(campo=>!["versao","status","vendedor_id"].includes(campo)))return Response.json({ok:false,erro:"Campo não permitido na atualização rápida do orçamento."},{status:400});
  const temVendedor=Object.prototype.hasOwnProperty.call(body,"vendedor_id");
  const temStatus=Object.prototype.hasOwnProperty.call(body,"status");
  if(temStatus&&typeof body.status!=="string")return Response.json({ok:false,erro:"Status de orçamento inválido."},{status:400});
  if(temVendedor&&body.vendedor_id!==null&&body.vendedor_id!==""&&(typeof body.vendedor_id!=="string"||!clienteIdValido(body.vendedor_id)))return Response.json({ok:false,erro:"Vendedor inválido."},{status:400});

  if(!temVendedor&&!temStatus){
    return Response.json({ok:false,erro:"Nenhuma alteração informada."},{status:400});
  }

  const vendedorId=temVendedor?(body.vendedor_id||null):undefined;
  const status=temStatus?String(body.status||"").toUpperCase():undefined;
  const statusPermitidos=["EM_ABERTO","PROPOSTA_ENVIADA","AGUARDANDO_CLIENTE","EM_NEGOCIACAO"];

  if(temStatus&&!statusPermitidos.includes(status!)){
    return Response.json({ok:false,erro:"Status de orçamento inválido."},{status:400});
  }

  if(temVendedor&&vendedorId){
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
    await client.query("SET LOCAL lock_timeout='3s'");
    const atual=await client.query(
      "SELECT vendedor_id,status,numero,md5(to_jsonb(processos)::text) AS versao FROM processos WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0]){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});
    }

    if(body.versao!==atual.rows[0].versao){
      await client.query("ROLLBACK");
      return Response.json({ok:false,erro:"Este orçamento foi alterado por outro operador. Atualize a lista antes de tentar novamente."},{status:409});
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

    await client.query("COMMIT");
    return Response.json({ok:true});
  }catch(error:any){
    await client.query("ROLLBACK");
    return quoteWriteFailure(error,"Não foi possível atualizar o orçamento.");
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
  if(!clienteIdValido(id))return Response.json({ok:false,erro:"Identificador de orçamento inválido."},{status:400});
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='3s'");
    const atual=await client.query(
      "SELECT numero,fase FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",
      [id]
    );
    if(!atual.rows[0]){await client.query("ROLLBACK");return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});}
    if(atual.rows[0].fase!=="ORCAMENTO"){await client.query("ROLLBACK");return Response.json({ok:false,erro:"Vendas não podem ser excluídas pela rota de Orçamentos."},{status:409});}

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
    return quoteWriteFailure(error,"Não foi possível excluir o orçamento.");
  }finally{
    client.release();
  }
}

function quoteWriteFailure(error:unknown,fallback:string){
 const e=error as {code?:string;message?:string};
 if(e?.code==="55P03"||e?.code==="40P01")return Response.json({ok:false,erro:"Orçamento em atualização. Aguarde e tente novamente."},{status:503});
 if(e?.code==="23503")return Response.json({ok:false,erro:"Referência vinculada indisponível. Atualize os dados e tente novamente."},{status:400});
 const known=["Quantidade inválida.","Valor unitário inválido.","Desconto inválido."].includes(e?.message||"");
 return Response.json({ok:false,erro:known?e.message:fallback},{status:known?400:500});
}
