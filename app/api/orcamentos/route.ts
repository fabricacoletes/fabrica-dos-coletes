import {calcularDescontoOrcamento} from "@/lib/quote-discount";
import {ensureQuoteDiscountSchema} from "@/lib/ensure-quote-discount-schema";
import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull } from "@/lib/commercial-name";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";
import {sincronizarEtiquetaOrcamento} from "@/lib/quote-status-sync";

export async function GET() {
  await ensureCommercialNamesNormalized();
  const [orcamentos, clientes, vendedores, produtos] = await Promise.all([
    db.query(`
      SELECT
        p.id, p.numero, p.data_criacao, p.prazo_dias_uteis, CASE WHEN EXISTS(SELECT 1 FROM whatsapp_threads wt JOIN whatsapp_thread_etiquetas wte ON wte.thread_id=wt.id JOIN whatsapp_etiquetas we ON we.id=wte.etiqueta_id WHERE wt.processo_id=p.id AND we.nome='AGUARDANDO PAGAMENTO' AND we.ativo=true) THEN 'AGUARDANDO_CLIENTE' WHEN p.status IN ('AGUARDANDO_CLIENTE','AGUARDANDO_PAGAMENTO') THEN 'AGUARDANDO_CLIENTE' ELSE 'EM_NEGOCIACAO' END AS status,
        p.valor_total, p.desconto_total, p.equipe_empresa, p.vendedor_id,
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
  const client = await db.connect();

  try {
    await client.query("BEGIN");
    if(body.whatsapp_thread_id){
      const thread=(await client.query(`SELECT t.id,t.cliente_id,p.id AS processo_id,p.numero,p.fase
        FROM whatsapp_threads t LEFT JOIN processos p ON p.id=t.processo_id AND p.ativo=true
        WHERE t.id=$1 AND t.ativo=true FOR UPDATE OF t`,[body.whatsapp_thread_id])).rows[0];
      if(!thread||String(thread.cliente_id)!==String(body.cliente_id))throw Error("O cliente não corresponde à conversa do WhatsApp.");
      if(thread.processo_id){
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
        Number(body.prazo_dias_uteis || 0) || null,
        body.observacoes || null,
        total,
        calculo.desconto,calculo.tipo,calculo.valor,
      ]
    );

    const processoId = processo.rows[0].id;
    if(body.whatsapp_thread_id)await client.query("UPDATE whatsapp_threads SET processo_id=$2,atualizado_em=now() WHERE id=$1",[body.whatsapp_thread_id,processoId]);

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


