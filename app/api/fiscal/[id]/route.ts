import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFiscalSchema } from "@/lib/ensure-fiscal-schema";
import { fiscalConnectionStatus } from "@/lib/fiscal/provider";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFiscalSchema();

  const { id } = await context.params;

  const [documento,itens,config] = await Promise.all([
    db.query(`
      SELECT
        fd.*, p.numero AS processo_numero, c.nome AS cliente_nome
      FROM fiscal_documentos fd
      JOIN processos p ON p.id=fd.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id
      WHERE fd.id=$1
      LIMIT 1
    `,[id]),
    db.query(`
      SELECT *
      FROM fiscal_documento_itens
      WHERE documento_id=$1
      ORDER BY descricao
    `,[id]),
    db.query("SELECT provedor, ambiente, conectado FROM fiscal_configuracao WHERE id=1")
  ]);

  if (!documento.rowCount) {
    return Response.json({ ok:false, erro:"Documento fiscal não encontrado." }, { status:404 });
  }

  return Response.json({
    documento:documento.rows[0],
    itens:itens.rows,
    configuracao:fiscalConnectionStatus(config.rows[0]),
  });
}


export async function PUT(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFiscalSchema();

  const { id } = await context.params;
  const body = await request.json().catch(()=>null);

  const documento = await db.query(
    "SELECT status FROM fiscal_documentos WHERE id=$1 LIMIT 1",
    [id]
  );

  if (!documento.rowCount) {
    return Response.json({ ok:false, erro:"Documento fiscal não encontrado." }, { status:404 });
  }

  if (documento.rows[0].status !== "RASCUNHO") {
    return Response.json(
      { ok:false, erro:"Somente documentos em rascunho podem ser editados." },
      { status:409 }
    );
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    if (body?.dados_destinatario) {
      await client.query(
        "UPDATE fiscal_documentos SET dados_destinatario=$1, atualizado_em=now() WHERE id=$2",
        [body.dados_destinatario, id]
      );
    }

    if (Array.isArray(body?.itens)) {
      for (const item of body.itens) {
        await client.query(
          `UPDATE fiscal_documento_itens SET
            descricao=$1, quantidade=$2, valor_unitario=$3, subtotal=$4,
            ncm=$5, cfop=$6, cst_csosn=$7, dados_fiscais=$8
            WHERE id=$9 AND documento_id=$10`,
          [
            item.descricao,
            Number(item.quantidade),
            Number(item.valor_unitario),
            Number(item.subtotal),
            item.ncm || null,
            item.cfop || null,
            item.cst_csosn || null,
            item.dados_fiscais || {},
            item.id,
            id,
          ]
        );
      }
    }

    if (body?.dados_fiscais) {
      await client.query(
        "UPDATE fiscal_documentos SET dados_fiscais=$1, atualizado_em=now() WHERE id=$2",
        [body.dados_fiscais, id]
      );
    }

    await client.query("COMMIT");
    return Response.json({ ok:true });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json(
      { ok:false, erro:error?.message ?? "Não foi possível atualizar o documento fiscal." },
      { status:400 }
    );
  } finally {
    client.release();
  }
}

