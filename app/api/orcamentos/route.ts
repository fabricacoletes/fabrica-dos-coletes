import {readQuoteBody,QuoteBodyTooLarge} from "@/lib/quote-body";
import {parseQuoteInput} from "@/lib/quote-input";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { nomeOuNull } from "@/lib/commercial-name";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";

export async function GET() {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureCommercialNamesNormalized();
  const [orcamentos, clientes, vendedores, produtos] = await Promise.all([
    db.query(`
      SELECT
        p.id, p.numero, p.data_criacao, p.prazo_dias_uteis, p.status, md5(to_jsonb(p)::text) AS versao,
        CASE WHEN p.desconto_total>0 AND p.valor_total=(SELECT COALESCE(SUM(subtotal),0) FROM processo_itens WHERE processo_id=p.id)
          THEN GREATEST(0,p.valor_total-p.desconto_total) ELSE p.valor_total END AS valor_total, p.desconto_total, p.equipe_empresa, p.vendedor_id,
        c.nome AS cliente_nome, c.whatsapp AS cliente_whatsapp, c.cpf_cnpj AS cliente_cpf_cnpj,
        v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
      WHERE p.fase='ORCAMENTO' AND p.ativo=true
      ORDER BY p.numero DESC
    `),
    db.query("SELECT id, nome, equipe_empresa, cpf_cnpj FROM clientes WHERE ativo=true ORDER BY nome"),
    db.query("SELECT id, nome FROM vendedores WHERE ativo=true ORDER BY nome"),
    db.query("SELECT id, codigo, nome, preco, tamanho FROM produtos WHERE ativo=true ORDER BY nome, codigo")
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

  let body;
  try{body=parseQuoteInput(await readQuoteBody(request))}
  catch(e){return Response.json({ok:false,erro:(e as Error).message},{status:e instanceof QuoteBodyTooLarge?413:400})}

  const client = await db.connect();

  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='3s'");

    const total=body.total,normalizados=body.itens;

    const processo = await client.query(
      `INSERT INTO processos (
        numero, fase, cliente_id, vendedor_id, equipe_empresa, origem,
        prazo_dias_uteis, status, observacoes, valor_total, desconto_total, ativo
      ) VALUES (
        NULL, 'ORCAMENTO', $1, $2, $3, $4, $5, 'EM_ABERTO', $6, $7, $8, true
      )
      RETURNING id, numero`,
      [
        body.cliente_id,
        body.vendedor_id,
        nomeOuNull(body.equipe_empresa),
        body.origem || "SISTEMA",
        body.prazo_dias_uteis,
        body.observacoes || null,
        total,
        body.desconto_total,
      ]
    );

    const processoId = processo.rows[0].id;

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
      [processoId, session.userId, { fase:"ORCAMENTO", status:"EM_ABERTO" }]
    );

    await client.query("COMMIT");

    return Response.json(
      { ok:true, id:processoId, numero:processo.rows[0].numero },
      { status:201 }
    );
  } catch (error:any) {
    await client.query("ROLLBACK");
    if(error?.code==="55P03"||error?.code==="40P01")return Response.json({ok:false,erro:"Cadastro em atualização. Aguarde e tente novamente."},{status:503});
    if(error?.code==="23503")return Response.json({ok:false,erro:"Cliente, vendedor ou produto não encontrado. Atualize os dados e tente novamente."},{status:400});
    if(error?.code==="22P02")return Response.json({ok:false,erro:"Identificador ou valor inválido."},{status:400});
    const messages=["Quantidade inválida.","Valor unitário inválido.","Desconto inválido."];
    const known=messages.includes(error?.message);
    return Response.json({ok:false,erro:known?error.message:"Não foi possível criar o orçamento."},{status:known?400:500});
  } finally {
    client.release();
  }
}
