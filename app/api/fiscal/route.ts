import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFiscalSchema } from "@/lib/ensure-fiscal-schema";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFiscalSchema();

  const [documentos, vendas] = await Promise.all([
    db.query(`
      SELECT
        fd.id, fd.processo_id, fd.tipo, fd.status, fd.provedor, fd.numero_externo,
        fd.chave_acesso, fd.protocolo, fd.valor_total, fd.motivo_erro,
        fd.criado_em, fd.atualizado_em,
        p.numero AS processo_numero,
        c.nome AS cliente_nome
      FROM fiscal_documentos fd
      JOIN processos p ON p.id=fd.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id
      ORDER BY fd.criado_em DESC
    `),
    db.query(`
      SELECT
        p.id, p.numero, p.valor_total, p.status, p.status_financeiro,
        c.nome AS cliente_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN fiscal_documentos fd ON fd.processo_id=p.id AND fd.tipo='NFE'
      WHERE p.fase='VENDA'
        AND p.ativo=true
        AND p.status <> 'CANCELADA'
        AND fd.id IS NULL
      ORDER BY p.numero DESC
      LIMIT 300
    `)
  ]);

  return Response.json({
    documentos:documentos.rows,
    vendas:vendas.rows,
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFiscalSchema();

  const body = await request.json().catch(()=>null);
  const processoId = String(body?.processo_id ?? "");

  if (!processoId) {
    return Response.json({ ok:false, erro:"Selecione uma venda." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const processo = await client.query(
      `SELECT
        p.id, p.numero, p.valor_total, p.fase, p.status,
        c.nome, c.cpf_cnpj, c.email, c.telefone, c.whatsapp,
        c.cep, c.logradouro, c.numero AS endereco_numero, c.complemento,
        c.bairro, c.cidade, c.uf
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      WHERE p.id=$1
      FOR UPDATE`,
      [processoId]
    );

    if (!processo.rowCount) throw new Error("Venda não encontrada.");
    if (processo.rows[0].fase !== "VENDA") throw new Error("Somente vendas podem gerar NF-e.");
    if (processo.rows[0].status === "CANCELADA") throw new Error("Venda cancelada não pode gerar NF-e.");

    const config = await client.query(
      "SELECT provedor FROM fiscal_configuracao WHERE id=1"
    );

    const destinatario = {
      nome:processo.rows[0].nome,
      documento:processo.rows[0].cpf_cnpj,
      email:processo.rows[0].email,
      telefone:processo.rows[0].telefone,
      whatsapp:processo.rows[0].whatsapp,
      endereco:{
        cep:processo.rows[0].cep,
        logradouro:processo.rows[0].logradouro,
        numero:processo.rows[0].endereco_numero,
        complemento:processo.rows[0].complemento,
        bairro:processo.rows[0].bairro,
        cidade:processo.rows[0].cidade,
        uf:processo.rows[0].uf,
      }
    };

    const documento = await client.query(
      `INSERT INTO fiscal_documentos
        (processo_id, tipo, status, provedor, dados_destinatario, valor_total, criado_por)
       VALUES ($1,'NFE','RASCUNHO',$2,$3,$4,$5)
       RETURNING id`,
      [
        processoId,
        config.rows[0]?.provedor ?? "GENERIC",
        destinatario,
        Number(processo.rows[0].valor_total ?? 0),
        session.userId
      ]
    );

    const itens = await client.query(
      `SELECT
        pi.produto_id,
        COALESCE(pi.descricao,p.nome) AS descricao,
        pi.quantidade,
        pi.valor_unitario,
        pi.subtotal,
        p.ncm,
        p.cfop_padrao,
        p.cst_csosn,
        p.dados_fiscais
      FROM processo_itens pi
      LEFT JOIN produtos p ON p.id=pi.produto_id
      WHERE pi.processo_id=$1
      ORDER BY pi.criado_em`,
      [processoId]
    );

    for (const item of itens.rows) {
      await client.query(
        `INSERT INTO fiscal_documento_itens
          (documento_id, produto_id, descricao, quantidade, valor_unitario, subtotal,
           ncm, cfop, cst_csosn, dados_fiscais)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          documento.rows[0].id,
          item.produto_id,
          item.descricao,
          item.quantidade,
          item.valor_unitario,
          item.subtotal,
          item.ncm,
          item.cfop_padrao,
          item.cst_csosn,
          item.dados_fiscais || {},
        ]
      );
    }

    await client.query("COMMIT");

    return Response.json({
      ok:true,
      id:documento.rows[0].id,
      processo_numero:processo.rows[0].numero,
    }, { status:201 });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível criar o rascunho fiscal." }, { status:400 });
  } finally {
    client.release();
  }
}
