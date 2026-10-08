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

  const catalogo=produtos.rows.map((p:any)=>({
    ...p,
    nomeNormalizado:normalizarTextoProduto(p.nome),
    codigoNormalizado:normalizarTextoProduto(p.codigo)
  }));

  const resultado=[] as Array<{
    produto_id:string;
    descricao:string;
    quantidade:number;
    valor_unitario:number;
    desconto:number;
    subtotal:number;
  }>;

  for(const item of itens){
    const alvo=normalizarTextoProduto(item.descricao);
    const codigo=normalizarTextoProduto(item.codigo);
    let encontrados:any[]=[];

    if(item.produto_id){
      encontrados=catalogo.filter((p:any)=>String(p.id)===String(item.produto_id));
    }
    if(!encontrados.length&&codigo){
      encontrados=catalogo.filter((p:any)=>p.codigoNormalizado===codigo);
    }
    if(!encontrados.length&&alvo){
      encontrados=catalogo.filter((p:any)=>
        p.nomeNormalizado===alvo ||
        (p.codigoNormalizado&&p.codigoNormalizado===alvo)
      );
    }

    // Tolerância apenas quando houver UM único produto compatível.
    // Isso evita a IA escolher uma variação errada por semelhança.
    if(!encontrados.length&&alvo){
      encontrados=catalogo.filter((p:any)=>
        p.nomeNormalizado.includes(alvo) || alvo.includes(p.nomeNormalizado)
      );
    }

    if(encontrados.length!==1){
      console.warn("[whatsapp-orcamento-produto-nao-vinculado]",JSON.stringify({
        descricao:item.descricao,
        quantidade:item.quantidade,
        candidatos:encontrados.map((p:any)=>({id:p.id,codigo:p.codigo,nome:p.nome}))
      }));
      continue;
    }

    const produto=encontrados[0];
    const valorUnitario=Number(produto.preco??0);
    const subtotal=item.quantidade*valorUnitario;

    resultado.push({
      produto_id:produto.id,
      descricao:String(produto.nome),
      quantidade:item.quantidade,
      valor_unitario:valorUnitario,
      desconto:0,
      subtotal
    });
  }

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
    const anterior=await db.query(`
      SELECT id,numero,fase,equipe_empresa
      FROM processos
      WHERE cliente_id=$1
        AND ativo=true
        AND id IS DISTINCT FROM $2
        AND fase IN ('VENDA','ORCAMENTO')
      ORDER BY
        CASE WHEN fase='VENDA' THEN 0 ELSE 1 END,
        COALESCE(data_fechamento,data_criacao) DESC,
        numero DESC
      LIMIT 1
    `,[args.clienteId,atual.rows[0]?.id??null]);
    pedidoAnterior=anterior.rows[0]??null;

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
    (!reposicao || Boolean(atual.rows[0]?.reposicao))
  ){
    const processoId=atual.rows[0].id;
    if(equipe){
      await db.query("UPDATE processos SET equipe_empresa=$1,atualizado_em=now() WHERE id=$2",[equipe,processoId]);
      await db.query("UPDATE clientes SET equipe_empresa=$1,atualizado_em=now() WHERE id=$2",[equipe,args.clienteId]);
    }
    if(itens.length){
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
