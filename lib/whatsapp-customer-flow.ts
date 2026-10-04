import { db } from "@/lib/db";
import { definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";

function digits(v:string){return String(v??"").replace(/\D/g,"")}

export async function garantirClienteWhatsapp(args:{waId:string;nome?:string|null;threadId?:string|null}){
  const numero=digits(args.waId);
  const nome=String(args.nome??"").trim()||("Cliente "+numero.slice(-4));

  const existente=await db.query(`
    SELECT id,nome,equipe_empresa,vendedor_padrao_id,foto_url
    FROM clientes
    WHERE ativo=true
      AND RIGHT(regexp_replace(COALESCE(whatsapp,''),'\\D','','g'),11)=RIGHT($1,11)
    ORDER BY criado_em DESC
    LIMIT 1
  `,[numero]);

  let cliente=existente.rows[0]??null;

  if(!cliente){
    const criado=await db.query(`
      INSERT INTO clientes
        (tipo_pessoa,nome,whatsapp,recebe_campanhas,ativo)
      VALUES ('PF',$1,$2,true,true)
      RETURNING id,nome,equipe_empresa,vendedor_padrao_id,foto_url,ativo
    `,[nome,"+"+numero]);
    cliente=criado.rows[0];
  }

  if(args.threadId){
    await db.query(`
      UPDATE whatsapp_threads
      SET cliente_id=$1,
          nome=COALESCE(NULLIF(nome,''),$2),
          atualizado_em=now()
      WHERE id=$3
    `,[cliente.id,nome,args.threadId]);
  }

  return cliente;
}

function normalizarItens(v:any):Array<{descricao:string;quantidade:number}>{
  if(!Array.isArray(v))return [];
  return v.map((x:any)=>({
    descricao:String(x?.descricao??x?.produto??"").trim(),
    quantidade:Number(x?.quantidade??0)
  })).filter(x=>x.descricao&&Number.isFinite(x.quantidade)&&x.quantidade>0);
}

export async function criarOuAtualizarOrcamentoWhatsapp(args:{
  threadId:string;
  clienteId:string;
  solicitouOrcamento:boolean;
  dados:Record<string,any>;
  resumo?:string|null;
}){
  if(!args.solicitouOrcamento)return null;

  const atual=await db.query(`
    SELECT p.id,p.numero,p.fase
    FROM whatsapp_threads t
    LEFT JOIN processos p ON p.id=t.processo_id
    WHERE t.id=$1
  `,[args.threadId]);

  const nomeCliente=String(args.dados?.nome_cliente??args.dados?.nome??"").trim()||null;
  const equipe=String(args.dados?.equipe_empresa??args.dados?.equipe??args.dados?.time??"").trim()||null;
  const itens=normalizarItens(args.dados?.itens_orcamento);

  if(nomeCliente){
    await db.query("UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2",[nomeCliente,args.clienteId]);
    await db.query("UPDATE whatsapp_threads SET nome=$1,atualizado_em=now() WHERE id=$2",[nomeCliente,args.threadId]);
  }

  if(atual.rows[0]?.id&&atual.rows[0]?.fase==="ORCAMENTO"){
    const processoId=atual.rows[0].id;
    if(equipe){
      await db.query("UPDATE processos SET equipe_empresa=$1,atualizado_em=now() WHERE id=$2",[equipe,processoId]);
      await db.query("UPDATE clientes SET equipe_empresa=$1,atualizado_em=now() WHERE id=$2",[equipe,args.clienteId]);
    }
    if(itens.length){
      const client=await db.connect();
      try{
        await client.query("BEGIN");
        await client.query(`
          DELETE FROM processo_itens
          WHERE processo_id=$1
            AND produto_id IS NULL
            AND COALESCE(valor_unitario,0)=0
            AND COALESCE(desconto,0)=0
        `,[processoId]);
        for(const item of itens){
          await client.query(`
            INSERT INTO processo_itens
              (processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal)
            VALUES ($1,NULL,$2,$3,0,0,0)
          `,[processoId,item.descricao,item.quantidade]);
        }
        await client.query("COMMIT");
      }catch(error){
        await client.query("ROLLBACK");
        console.error("[whatsapp-orcamento-itens]",error);
      }finally{
        client.release();
      }
    }
    await definirEtiquetaEtapaWhatsapp(args.threadId,"Orçamento");
    return {id:processoId,numero:atual.rows[0].numero,criado:false};
  }

  const cliente=await db.query("SELECT vendedor_padrao_id FROM clientes WHERE id=$1",[args.clienteId]);
  let vendedorId=cliente.rows[0]?.vendedor_padrao_id??null;
  if(!vendedorId){
    const coluna=await db.query(`
      SELECT is_nullable
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='processos' AND column_name='vendedor_id'
      LIMIT 1
    `);
    if(coluna.rows[0]?.is_nullable==="NO"){
      const vendedor=await db.query("SELECT id FROM vendedores WHERE ativo=true ORDER BY criado_em LIMIT 1");
      vendedorId=vendedor.rows[0]?.id??null;
    }
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const p=await client.query(`
      INSERT INTO processos
        (numero,fase,cliente_id,vendedor_id,equipe_empresa,origem,prazo_dias_uteis,status,observacoes,valor_total,desconto_total,ativo)
      VALUES
        (NULL,'ORCAMENTO',$1,$2,$3,'WHATSAPP',NULL,'EM_ABERTO',$4,0,0,true)
      RETURNING id,numero
    `,[args.clienteId,vendedorId,equipe,args.resumo||"Orçamento iniciado automaticamente pelo atendimento do WhatsApp."]);

    for(const item of itens){
      await client.query(`
        INSERT INTO processo_itens
          (processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal)
        VALUES ($1,NULL,$2,$3,0,0,0)
      `,[p.rows[0].id,item.descricao,item.quantidade]);
    }

    await client.query("UPDATE whatsapp_threads SET processo_id=$1,atualizado_em=now() WHERE id=$2",[p.rows[0].id,args.threadId]);

    if(equipe){
      await client.query("UPDATE clientes SET equipe_empresa=COALESCE(NULLIF(equipe_empresa,''),$1),atualizado_em=now() WHERE id=$2",[equipe,args.clienteId]);
    }

    await client.query("COMMIT");
    await definirEtiquetaEtapaWhatsapp(args.threadId,"Orçamento");
    return {id:p.rows[0].id,numero:p.rows[0].numero,criado:true};
  }catch(error){
    await client.query("ROLLBACK");
    console.error("[whatsapp-orcamento]",error);
    return null;
  }finally{
    client.release();
  }
}
