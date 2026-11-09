import {ensureWhatsappOrderLinksSchema,registrarVinculoPedido} from "@/lib/whatsapp-order-links";
import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { localizarPedidoReposicao } from "@/lib/whatsapp-reposicao-lookup";
import { db } from "@/lib/db";
import { definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";
import { nomeOuNull, normalizarNomeCadastro } from "@/lib/commercial-name";

function digits(v:string){return String(v??"").replace(/\D/g,"")}

export async function garantirClienteWhatsapp(args:{waId:string;nome?:string|null;threadId?:string|null}){
  const numero=digits(args.waId);
  const nome=normalizarNomeCadastro(args.nome)||("CLIENTE "+numero.slice(-4));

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

function normalizarTextoProduto(v:any){
  return String(v??"")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g," ")
    .trim()
    .replace(/\s+/g," ");
}

function normalizarItens(v:any):Array<{produto_id:string|null;codigo:string|null;descricao:string;quantidade:number}>{
  if(!Array.isArray(v))return [];
  return v.map((x:any)=>({
    produto_id:x?.produto_id?String(x.produto_id):null,
    codigo:x?.codigo?String(x.codigo).trim():null,
    descricao:String(x?.descricao??x?.produto??x?.nome??"").trim(),
    quantidade:Number(x?.quantidade??0)
  })).filter(x=>(x.produto_id||x.codigo||x.descricao)&&Number.isFinite(x.quantidade)&&x.quantidade>0);
}

export type ProdutoCatalogoTeste={id:string;codigo:string|null;nome:string;preco:number|string|null};
export type ItemParaOrcamento={produto_id?:string|null;codigo?:string|null;descricao?:string|null;quantidade:number};
export function validarItensNoCatalogoSomenteLeitura(
  itens:ItemParaOrcamento[],produtos:ProdutoCatalogoTeste[]
){
  const normalizados=(produtos||[]).map(p=>({...p,nomeNormalizado:normalizarTextoProduto(p.nome),codigoNormalizado:normalizarTextoProduto(p.codigo)}));
  const resolvidos=itens.map((item,index)=>{
    const id=String(item.produto_id||"").trim(),codigo=normalizarTextoProduto(item.codigo),descricao=normalizarTextoProduto(item.descricao);
    const quantidade=Number(item.quantidade);
    if(!Number.isFinite(quantidade)||quantidade<=0)return {index,ok:false,erro:"QUANTIDADE_INVALIDA",candidatos:0};
    if(!id&&!codigo&&!descricao)return {index,ok:false,erro:"PRODUTO_NAO_INFORMADO",candidatos:0};
    // Identificadores explícitos são restrições fortes: não recorrer a nome aproximado
    // se o ID/código especificado for inexistente ou corresponder a outro produto.
    let encontrados=id?normalizados.filter(p=>String(p.id)===id):normalizados;
    if(codigo)encontrados=encontrados.filter(p=>p.codigoNormalizado===codigo);
    if(descricao){
      if(id||codigo)encontrados=encontrados.filter(p=>p.nomeNormalizado===descricao||p.codigoNormalizado===descricao);
      else{
        let exatos=encontrados.filter(p=>p.nomeNormalizado===descricao||p.codigoNormalizado===descricao);
        if(!exatos.length)exatos=encontrados.filter(p=>p.nomeNormalizado.includes(descricao)||descricao.includes(p.nomeNormalizado));
        encontrados=exatos;
      }
    }
    if(encontrados.length!==1)return {index,ok:false,erro:encontrados.length?"PRODUTO_AMBIGUO":"PRODUTO_NAO_ENCONTRADO",candidatos:encontrados.length};
    const p=encontrados[0],preco=Number(p.preco);
    if(!Number.isFinite(preco)||preco<=0)return {index,ok:false,erro:"PRECO_INVALIDO",candidatos:1};
    const subtotal=Number((preco*quantidade).toFixed(2));
    if(!Number.isFinite(subtotal)||subtotal<=0)return {index,ok:false,erro:"SUBTOTAL_INVALIDO",candidatos:1};
    return {index,ok:true,produto_id:p.id,codigo:p.codigo,descricao:p.nome,quantidade,valor_unitario:preco,subtotal,candidatos:1};
  });
  return {aprovado:itens.length>0&&resolvidos.every(x=>x.ok),itens:resolvidos,valor_total:resolvidos.reduce((t,x)=>t+("subtotal" in x?Number(x.subtotal):0),0)};
}

async function vincularItensAoCatalogo(
  client:any,
  itens:Array<{produto_id:string|null;codigo:string|null;descricao:string;quantidade:number}>
):Promise<Array<{
  produto_id:string;
  descricao:string;
  quantidade:number;
  valor_unitario:number;
  desconto:number;
  subtotal:number;
}>>{
  if(!itens.length)return [];

  const produtos=await client.query(`
    SELECT id,codigo,nome,preco
    FROM produtos
    WHERE ativo=true
    ORDER BY nome,codigo
  `);
  const avaliacao=validarItensNoCatalogoSomenteLeitura(itens,produtos.rows);
  if(!avaliacao.aprovado){
    console.warn("[whatsapp-orcamento-catalogo-bloqueado]",JSON.stringify({
      erros:avaliacao.itens.filter(x=>!x.ok).map(x=>({index:x.index,erro:"erro" in x?x.erro:"DESCONHECIDO"}))
    }));
    return [];
  }
  const resultado=avaliacao.itens.filter(x=>x.ok).map(x=>({
    produto_id:String("produto_id" in x?x.produto_id:""),
    descricao:String("descricao" in x?x.descricao:""),
    quantidade:Number("quantidade" in x?x.quantidade:0),
    valor_unitario:Number("valor_unitario" in x?x.valor_unitario:0),
    desconto:0,
    subtotal:Number("subtotal" in x?x.subtotal:0)
  }));

  return resultado;
}

export async function criarOuAtualizarOrcamentoWhatsapp(args:{
  threadId:string;
  clienteId:string;
  solicitouOrcamento:boolean;
  solicitouReposicao?:boolean;
  permitirItensIncompletos?:boolean;
  dados:Record<string,any>;
  resumo?:string|null;
}){
  if(!args.solicitouOrcamento)return null;

  const atual=await db.query(`
    SELECT p.id,p.numero,p.fase,p.origem,COALESCE(p.reposicao,false) AS reposicao,p.equipe_empresa
    FROM whatsapp_threads t
    LEFT JOIN processos p ON p.id=t.processo_id
    WHERE t.id=$1
  `,[args.threadId]);

  const nomeCliente=nomeOuNull(args.dados?.nome_cliente??args.dados?.nome);
  let equipe=nomeOuNull(args.dados?.equipe_empresa??args.dados?.equipe??args.dados?.time);
  const itens=normalizarItens(args.dados?.itens_orcamento);
  const reposicao=Boolean(args.solicitouReposicao);

  // Trava de segurança do ERP (independente da classificação da IA):
  // uma confirmação não pode gerar orçamento vazio, com quantidade inválida
  // ou com alterações de dados críticos ainda pendentes de validação.
  const dadosRecebidos=Array.isArray(args.dados?.itens_orcamento)?args.dados.itens_orcamento:[];
  const alteracoesPendentes=args.dados?.__controle?.alteracoes_pendentes;
  const haPendencias=Boolean(alteracoesPendentes&&typeof alteracoesPendentes==="object"&&Object.keys(alteracoesPendentes).length);
  const itensInvalidos=dadosRecebidos.some((item:any)=>
    !item||!String(item.descricao??item.produto??item.nome??item.codigo??item.produto_id??"").trim()||
    !Number.isFinite(Number(item.quantidade))||Number(item.quantidade)<=0
  );
  if(!nomeCliente||dadosRecebidos.length===0||itensInvalidos||itens.length!==dadosRecebidos.length||haPendencias){
    console.warn("[whatsapp-orcamento-bloqueado]",JSON.stringify({
      threadId:args.threadId,semNome:!nomeCliente,semItens:dadosRecebidos.length===0,
      itensInvalidos:itensInvalidos||itens.length!==dadosRecebidos.length,haPendencias
    }));
    return null;
  }

  let pedidoAnterior:any=null;
  if(reposicao){
    const anterior=await localizarPedidoReposicao(args.clienteId,args.dados);
    pedidoAnterior=anterior.status==="ENCONTRADO"?anterior.venda:null;
    if(!pedidoAnterior){
      // Reposição requer vínculo com pedido anterior do mesmo cliente.
      // Sem referência válida, manter para identificação/revisão humana.
      console.warn("[whatsapp-reposicao-sem-pedido]",JSON.stringify({threadId:args.threadId}));
      return null;
    }

    if(!equipe){
      const clienteEquipe=await db.query("SELECT equipe_empresa FROM clientes WHERE id=$1",[args.clienteId]);
      equipe=nomeOuNull(
        pedidoAnterior?.equipe_empresa||
        clienteEquipe.rows[0]?.equipe_empresa
      );
    }
  }

  if(nomeCliente){
    await db.query("UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2",[nomeCliente,args.clienteId]);
    await db.query("UPDATE whatsapp_threads SET nome=$1,atualizado_em=now() WHERE id=$2",[nomeCliente,args.threadId]);
  }

  if(
    atual.rows[0]?.id &&
    atual.rows[0]?.fase==="ORCAMENTO" &&
    Boolean(atual.rows[0]?.reposicao)===reposicao
  ){
    const processoId=atual.rows[0].id;
    if(equipe){
      await db.query("UPDATE processos SET equipe_empresa=$1,atualizado_em=now() WHERE id=$2",[equipe,processoId]);
      await db.query("UPDATE clientes SET equipe_empresa=$1,atualizado_em=now() WHERE id=$2",[equipe,args.clienteId]);
    }
    if(itens.length){
      await ensureWhatsappOrderLinksSchema();
      const client=await db.connect();
      try{
        await client.query("BEGIN");
        const vinculados=await vincularItensAoCatalogo(client,itens);

        if(vinculados.length!==itens.length){
          console.warn("[whatsapp-orcamento-incompleto]",JSON.stringify({
            processoId,
            recebidos:itens.length,
            vinculados:vinculados.length
          }));
          await client.query("ROLLBACK");
          return {
            id:processoId,
            numero:atual.rows[0].numero,
            criado:false,
            reposicao:Boolean(atual.rows[0]?.reposicao),
            equipe,
            itensIncompletos:true
          };
        }

        if(vinculados.length){
          // Orçamentos originados do WhatsApp são reconstruídos a partir do
          // conjunto completo de itens confirmado na conversa. Isso evita
          // duplicidade a cada nova mensagem do cliente.
          if(String(atual.rows[0]?.origem??"").startsWith("WHATSAPP")){
            await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[processoId]);
          }else{
            await client.query(`
              DELETE FROM processo_itens
              WHERE processo_id=$1
                AND produto_id IS NULL
                AND COALESCE(valor_unitario,0)=0
                AND COALESCE(desconto,0)=0
            `,[processoId]);
          }

          for(const item of vinculados){
            await client.query(`
              INSERT INTO processo_itens
                (processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal)
              VALUES ($1,$2,$3,$4,$5,$6,$7)
            `,[
              processoId,
              item.produto_id,
              item.descricao,
              item.quantidade,
              item.valor_unitario,
              item.desconto,
              item.subtotal
            ]);
          }

          const total=vinculados.reduce((s,item)=>s+item.subtotal,0);
          await client.query(`
            UPDATE processos
               SET valor_total=$1,
                   atualizado_em=now()
             WHERE id=$2
          `,[total,processoId]);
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
    return {id:processoId,numero:atual.rows[0].numero,criado:false,reposicao:Boolean(atual.rows[0]?.reposicao),equipe};
  }

  const cliente=await db.query("SELECT vendedor_padrao_id,equipe_empresa FROM clientes WHERE id=$1",[args.clienteId]);
  if(!equipe)equipe=nomeOuNull(cliente.rows[0]?.equipe_empresa);
  // Atendimento automático não atribui vendedor padrão por conveniência.
  // O vendedor só é definido quando alguém assume a conversa.
  const responsavel=await db.query(
    "SELECT responsavel_id FROM whatsapp_threads WHERE id=$1 AND ativo=true LIMIT 1",
    [args.threadId]
  );
  let vendedorId=responsavel.rows[0]?.responsavel_id??null;
  if(!vendedorId){
    const coluna=await db.query(`
      SELECT is_nullable
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='processos' AND column_name='vendedor_id'
      LIMIT 1
    `);
    if(coluna.rows[0]?.is_nullable==="NO"){
      const vendedor=await db.query(`SELECT id FROM vendedores WHERE ativo=true AND ${vendedorComercialSql()} ORDER BY criado_em LIMIT 1`);
      vendedorId=vendedor.rows[0]?.id??null;
    }
  }

  await ensureWhatsappOrderLinksSchema();
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    // Serializa criação por conversa para impedir dois orçamentos quando
    // eventos do WhatsApp chegam simultaneamente.
    const travada=await client.query(`
      SELECT t.processo_id,p.id,p.numero,p.fase,p.reposicao
      FROM whatsapp_threads t
      LEFT JOIN processos p ON p.id=t.processo_id AND p.ativo=true
      WHERE t.id=$1 FOR UPDATE OF t
    `,[args.threadId]);
    if(!travada.rowCount)throw new Error("Conversa não encontrada.");
    const existente=travada.rows[0];
    if(existente.id&&existente.fase==="ORCAMENTO"&&Boolean(existente.reposicao)===reposicao){
      await client.query("COMMIT");
      console.info("[whatsapp-orcamento-concorrencia]",JSON.stringify({threadId:args.threadId,reutilizado:true}));
      return {id:existente.id,numero:existente.numero,criado:false,reposicao:Boolean(existente.reposicao),equipe};
    }
    const p=await client.query(`
      INSERT INTO processos
        (numero,fase,cliente_id,vendedor_id,equipe_empresa,origem,prazo_dias_uteis,status,observacoes,valor_total,desconto_total,reposicao,ativo)
      VALUES
        (NULL,'ORCAMENTO',$1,$2,$3,$4,NULL,'EM_ABERTO',$5,0,0,$6,true)
      RETURNING id,numero
    `,[
      args.clienteId,
      vendedorId,
      equipe,
      reposicao?"WHATSAPP_REPOSICAO":"WHATSAPP",
      reposicao
        ?("Orçamento de reposição iniciado automaticamente pelo WhatsApp."+(pedidoAnterior?.numero?" Pedido anterior #"+pedidoAnterior.numero+".":""))
        :(
          (args.resumo||"Orçamento iniciado a partir do atendimento do WhatsApp.")+
          (args.permitirItensIncompletos&&itens.length
            ?"\nDados informados na conversa: "+JSON.stringify(args.dados)
            :"")
        ),
      reposicao
    ]);

    const vinculados=await vincularItensAoCatalogo(client,itens);
    const itensIncompletos=vinculados.length!==itens.length;
    if(itensIncompletos&&!args.permitirItensIncompletos){
      throw new Error("Nem todos os itens do orçamento foram vinculados ao catálogo.");
    }
    for(const item of vinculados){
      await client.query(`
        INSERT INTO processo_itens
          (processo_id,produto_id,descricao,quantidade,valor_unitario,desconto,subtotal)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      `,[
        p.rows[0].id,
        item.produto_id,
        item.descricao,
        item.quantidade,
        item.valor_unitario,
        item.desconto,
        item.subtotal
      ]);
    }

    const valorTotal=vinculados.reduce((s,item)=>s+item.subtotal,0);
    await client.query("UPDATE processos SET valor_total=$1,atualizado_em=now() WHERE id=$2",[
      valorTotal,
      p.rows[0].id
    ]);

    await registrarVinculoPedido(client,args.threadId,p.rows[0].id);
    await client.query("UPDATE whatsapp_threads SET processo_id=$1,atualizado_em=now() WHERE id=$2",[p.rows[0].id,args.threadId]);

    if(equipe){
      await client.query("UPDATE clientes SET equipe_empresa=COALESCE(NULLIF(equipe_empresa,''),$1),atualizado_em=now() WHERE id=$2",[equipe,args.clienteId]);
    }

    await client.query("COMMIT");
    await definirEtiquetaEtapaWhatsapp(args.threadId,"Orçamento");
    return {
      id:p.rows[0].id,
      numero:p.rows[0].numero,
      criado:true,
      reposicao,
      equipe,
      pedidoAnteriorNumero:pedidoAnterior?.numero??null,
      itensIncompletos
    };
  }catch(error){
    await client.query("ROLLBACK");
    console.error("[whatsapp-orcamento]",error);
    return null;
  }finally{
    client.release();
  }
}


