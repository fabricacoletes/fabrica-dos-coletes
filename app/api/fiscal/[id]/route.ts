import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFiscalSchema } from "@/lib/ensure-fiscal-schema";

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
    configuracao:config.rows[0],
  });
}
