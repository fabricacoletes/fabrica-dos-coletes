import {createHash} from "node:crypto";
import {ensureWhatsappOrderLinksSchema,selecionarPedidoConversa} from "@/lib/whatsapp-order-links";
import {calcularDescontoOrcamento} from "@/lib/quote-discount";
import {ensureQuoteDiscountSchema} from "@/lib/ensure-quote-discount-schema";
import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull, normalizarNomeCadastro } from "@/lib/commercial-name";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";
import {sincronizarEtiquetaOrcamento} from "@/lib/quote-status-sync";

export async function GET() {
  await ensureCommercialNamesNormalized();
  const [orcamentos, clientes, vendedores, produtos] = await Promise.all([
    db.query(`
      SELECT
        p.id, p.numero, p.data_criacao, p.prazo_dias_uteis, CASE WHEN EXISTS(SELECT 1 FROM whatsapp_threads wt JOIN whatsapp_thread_etiquetas wte ON wte.thread_id=wt.id JOIN whatsapp_etiquetas we ON we.id=wte.etiqueta_id WHERE wt.processo_id=p.id AND we.nome='AGUARDANDO PAGAMENTO' AND we.ativo=true) THEN 'AGUARDANDO_CLIENTE' WHEN p.status IN ('AGUARDANDO_CLIENTE','AGUARDANDO_PAGAMENTO') THEN 'AGUARDANDO_CLIENTE' ELSE 'EM_NEGOCIACAO' END AS status,
        p.valor_total, p.desconto_total, p.equipe_empresa, p.vendedor_id, p.reposicao,
        COALESCE((SELECT SUM(pg.valor) FROM pagamentos pg WHERE pg.processo_id=p.id),0) AS valor_pago,
        c.nome AS cliente_nome, c.whatsapp AS cliente_whatsapp, c.cpf_cnpj AS cliente_cpf_cnpj,
        v.nome AS vendedor_nome,
        (SELECT COALESCE(SUM(pi.quantidade),0) FROM processo_itens pi WHERE pi.processo_id=p.id) AS quantidade_pecas
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id AND ${vendedorComercialSql('v')}
      WHERE p.fase='ORCAMENTO' AND p.ativo=true
      ORDER BY p.numero DESC
    `),
    db.query("SELECT id, nome, equipe_empresa, cpf_cnpj FROM clientes WHERE ativo=true ORDER BY nome"),
    db.query(`SELECT id, nome FROM vendedores WHERE ativo=true AND ${vendedorComercialSql()} ORDER BY nome`),
    db.query("SELECT id, codigo, nome, preco, tecido, tamanho, manga, publico FROM produtos WHERE ativo=true ORDER BY nome, codigo")
  ]);

  return Response.json({
    orcamentos: orcamentos.rows,
    clientes: clientes.rows,
    vendedores: vendedores.rows,
    produtos: produtos.rows,
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  const body = await request.json().catch(() => null);
  const itens = Array.isArray(body?.itens) ? body.itens : [];

  if (!body?.cliente_id) {
    return Response.json({ ok:false, erro:"Selecione o cliente." }, { status:400 });
  }

  if (!body?.vendedor_id) {
    return Response.json({ ok:false, erro:"Selecione o vendedor." }, { status:400 });
  }

  if (!itens.length) {
    return Response.json({ ok:false, erro:"Adicione pelo menos um produto." }, { status:400 });
  }

  const vendedor=await db.query(`SELECT id FROM vendedores WHERE id=$1 AND ativo=true AND ${vendedorComercialSql()} LIMIT 1`,[body.vendedor_id]);
  if(!vendedor.rowCount)return Response.json({ok:false,erro:"Selecione um vendedor ativo."},{status:400});

  await ensureQuoteDiscountSchema();
  if(body.whatsapp_thread_id)await ensureWhatsappOrderLinksSchema();
  const novo=body.novo_orcamento===true;
  // O nome editado em Novo pertence ao cliente já vinculado à conversa.
  // Aplicar somente ao criar o orçamento; abrir/cancelar o modal não renomeia.
  const temNomeEditado=Boolean(body.whatsapp_thread_id&&novo&&Object.prototype.hasOwnProperty.call(body,'cliente_nome'));
  const nomeCliente=temNomeEditado?normalizarNomeCadastro(body.cliente_nome):null;
  if(temNomeEditado&&(typeof body.cliente_nome!=="string"||body.cliente_nome.length>100||!nomeCliente||nomeCliente.length>100))
    return Response.json({ok:false,erro:"Informe um nome de cliente válido, com até 100 caracteres."},{status:400});
  const solicitacaoId=String(body.solicitacao_id||'');
  if(body.whatsapp_thread_id&&novo&&(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(solicitacaoId)||!Object.prototype.hasOwnProperty.call(body,'processo_anterior_id')))
    return Response.json({erro:'Atualize o formulário para iniciar um novo orçamento.'},{status:400});
  const hash=createHash('sha256').update(JSON.stringify({cliente:body.cliente_id,...(temNomeEditado?{cliente_nome:nomeCliente}:{}),vendedor:body.vendedor_id,equipe:body.equipe_empresa,prazo:body.prazo_dias_uteis,observacoes:body.observacoes,itens,desconto_tipo:body.desconto_tipo,desconto_valor:body.desconto_valor})).digest('hex');
  const prazoInformado=body.prazo_dias_uteis;
  const prazoDias=prazoInformado==null||prazoInformado===""?10:Number(prazoInformado);
  if(!Number.isInteger(prazoDias)||prazoDias<1||prazoDias>365)return Response.json({ok:false,erro:"Informe um prazo de 1 a 365 dias úteis."},{status:400});

  const client = await db.connect();

  try {
    await client.query("BEGIN");
    if(body.whatsapp_thread_id){
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['fluxo-publicado:'+body.whatsapp_thread_id]);
      await client.query('SELECT p.id FROM processos p JOIN whatsapp_threads t ON t.processo_id=p.id WHERE t.id=$1 FOR UPDATE OF p',[body.whatsapp_thread_id]);
      const thread=(await client.query(`SELECT t.id,t.cliente_id,p.id AS processo_id,p.numero,p.fase
        FROM whatsapp_threads t LEFT JOIN processos p ON p.id=t.processo_id AND p.ativo=true
        WHERE t.id=$1 AND t.ativo=true FOR UPDATE OF t`,[body.whatsapp_thread_id])).rows[0];
      if(!thread||String(thread.cliente_id)!==String(body.cliente_id))throw Error("O cliente não corresponde à conversa do WhatsApp.");
      if(novo){
        const repetido=(await client.query('SELECT processo_id,solicitacao_hash FROM whatsapp_thread_processos WHERE thread_id=$1 AND solicitacao_id=$2',[body.whatsapp_thread_id,solicitacaoId])).rows[0];
        if(repetido){
          if(repetido.solicitacao_hash!==hash)throw Error('Esta solicitação já foi salva com outros dados. Abra um novo formulário.');
          await client.query('COMMIT');return Response.json({ok:true,existente:true,id:repetido.processo_id});
        }
        if((thread.processo_id||null)!==(body.processo_anterior_id||null))throw Error('O pedido atual mudou. Reabra Novo orçamento na conversa.');
      }
      if(thread.processo_id&&!novo){
        if(thread.fase!=="ORCAMENTO")throw Error("Esta conversa já tem uma venda ou pedido vinculado.");
        await client.query("COMMIT");
        return Response.json({ok:true,existente:true,id:thread.processo_id,numero:thread.numero});
      }
    }

    const calculo=calcularDescontoOrcamento(itens,body.desconto_tipo||"VALOR",body.desconto_valor??body.desconto_total??0);
    const total=calculo.total,normalizados=calculo.itens;

    const processo = await client.query(
      `INSERT INTO processos (
        numero, fase, cliente_id, vendedor_id, equipe_empresa, origem,
        prazo_dias_uteis, status, observacoes, valor_total, desconto_total, desconto_tipo, desconto_valor, ativo
      ) VALUES (
        NULL, 'ORCAMENTO', $1, $2, $3, $4, $5, 'EM_NEGOCIACAO', $6, $7, $8, $9, $10, true
      )
      RETURNING id, numero`,
      [
        body.cliente_id,
        body.vendedor_id,
        nomeOuNull(body.equipe_empresa),
        body.whatsapp_thread_id?"WHATSAPP":body.origem || "SISTEMA",
        prazoDias,
        body.observacoes || null,
        total,
        calculo.desconto,calculo.tipo,calculo.valor,
      ]
    );

    const processoId = processo.rows[0].id;
    if(body.whatsapp_thread_id){
      const anterior=(await client.query('SELECT processo_id FROM whatsapp_threads WHERE id=$1',[body.whatsapp_thread_id])).rows[0]?.processo_id||null;
      await selecionarPedidoConversa(client,body.whatsapp_thread_id,processoId,session.userId,anterior,novo?solicitacaoId:undefined);
      if(novo)await client.query('UPDATE whatsapp_thread_processos SET solicitacao_hash=$3 WHERE thread_id=$1 AND processo_id=$2',[body.whatsapp_thread_id,processoId,hash]);
    }

    for (const item of normalizados) {
      await client.query(
        `INSERT INTO processo_itens
          (processo_id, produto_id, descricao, quantidade, valor_unitario, desconto, subtotal)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          processoId,
          item.produto_id,
          item.descricao,
          item.quantidade,
          item.valor_unitario,
          item.desconto,
          item.subtotal,
        ]
      );
    }

    if(nomeCliente){
      const clienteAtualizado=await client.query("UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2 AND ativo=true RETURNING id",[nomeCliente,body.cliente_id]);
      if(!clienteAtualizado.rowCount)throw Error("Cliente da conversa indisponível. Confira o cadastro.");
      // selecionarPedidoConversa restaura o contexto do pedido; gravar o nome depois disso.
      await client.query(`UPDATE whatsapp_threads SET nome=$1,
        dados_coletados=(CASE WHEN jsonb_typeof(dados_coletados)='object' THEN dados_coletados ELSE '{}'::jsonb END)
          || jsonb_build_object('nome_cliente',$1::text),atualizado_em=now()
        WHERE id=$2 AND cliente_id=$3`,[nomeCliente,body.whatsapp_thread_id,body.cliente_id]);
    }

    await client.query(
      `INSERT INTO processo_historico
        (processo_id, tipo_evento, descricao, usuario_id, dados_novos)
       VALUES ($1,'CRIACAO','Orçamento criado',$2,$3)`,
      [processoId, session.userId, { fase:"ORCAMENTO", status:"EM_NEGOCIACAO" }]
    );

    await sincronizarEtiquetaOrcamento(client,processoId,"EM_NEGOCIACAO");
    await client.query("COMMIT");

    return Response.json(
      { ok:true, id:processoId, numero:processo.rows[0].numero },
      { status:201 }
    );
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json(
      { ok:false, erro:error?.message ?? "Não foi possível criar o orçamento." },
      { status:400 }
    );
  } finally {
    client.release();
  }
}



