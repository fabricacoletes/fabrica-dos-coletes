import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFiscalSchema } from "@/lib/ensure-fiscal-schema";
import { ensureCompanySchema } from "@/lib/ensure-company-schema";
import { fiscalConnectionStatus, getFiscalProvider } from "@/lib/fiscal/provider";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await Promise.all([ensureFiscalSchema(), ensureCompanySchema()]);

  const { id } = await context.params;

  const [documento,itens,config,empresa] = await Promise.all([
    db.query("SELECT * FROM fiscal_documentos WHERE id=$1 LIMIT 1",[id]),
    db.query("SELECT * FROM fiscal_documento_itens WHERE documento_id=$1 ORDER BY descricao",[id]),
    db.query("SELECT provedor, ambiente, conectado FROM fiscal_configuracao WHERE id=1"),
    db.query("SELECT * FROM empresa_configuracao WHERE id=1")
  ]);

  if (!documento.rowCount) {
    return Response.json({ ok:false, erro:"Documento fiscal não encontrado." }, { status:404 });
  }

  if (!fiscalConnectionStatus(config.rows[0]).conectado) {
    return Response.json(
      { ok:false, erro:"Nenhum provedor fiscal está conectado. O rascunho pode ser revisado, mas ainda não pode ser transmitido." },
      { status:409 }
    );
  }

  const doc = documento.rows[0];
  if (doc.status !== "RASCUNHO") {
    return Response.json({ ok:false, erro:"Somente rascunhos podem iniciar uma transmissão." }, { status:409 });
  }
  const emitente = empresa.rows[0] ?? {};
  const destinatario = doc.dados_destinatario ?? {};

  const faltas:string[] = [];

  if (!emitente.cnpj) faltas.push("CNPJ do emitente");
  if (!emitente.razao_social) faltas.push("Razão social do emitente");
  if (!emitente.cep || !emitente.logradouro || !emitente.numero || !emitente.cidade || !emitente.uf) {
    faltas.push("Endereço completo do emitente");
  }

  if (!destinatario.documento) faltas.push("CPF/CNPJ do cliente");
  if (!destinatario.nome) faltas.push("Nome do cliente");

  for (const item of itens.rows) {
    if (!item.ncm) faltas.push(`NCM do item "${item.descricao}"`);
    if (!item.cfop) faltas.push(`CFOP do item "${item.descricao}"`);
    if (!item.cst_csosn) faltas.push(`CST/CSOSN do item "${item.descricao}"`);
  }

  if (faltas.length) {
    return Response.json(
      { ok:false, erro:"Preencha os dados fiscais obrigatórios antes de transmitir.", faltas },
      { status:400 }
    );
  }

  const provider = getFiscalProvider(config.rows[0].provedor);

  try {
    await db.query(
      "UPDATE fiscal_documentos SET status='TRANSMITINDO', atualizado_em=now() WHERE id=$1",
      [id]
    );

    const result = await provider.transmit({
      documentoId:id,
      tipo:"NFE",
      emitente,
      destinatario,
      itens:itens.rows,
      dadosFiscais:doc.dados_fiscais ?? {},
      valorTotal:Number(doc.valor_total ?? 0),
    });

    await db.query(
      `UPDATE fiscal_documentos SET
        status=$1, numero_externo=$2, chave_acesso=$3, protocolo=$4,
        motivo_erro=$5, atualizado_em=now()
        WHERE id=$6`,
      [
        result.status,
        result.numeroExterno ?? null,
        result.chaveAcesso ?? null,
        result.protocolo ?? null,
        result.mensagem ?? null,
        id,
      ]
    );

    return Response.json({ ok:true, ...result });
  } catch (error:any) {
    await db.query(
      "UPDATE fiscal_documentos SET status='ERRO', motivo_erro=$1, atualizado_em=now() WHERE id=$2",
      [error?.message ?? "Erro fiscal.", id]
    );

    return Response.json(
      { ok:false, erro:error?.message ?? "Não foi possível transmitir a NF-e." },
      { status:400 }
    );
  }
}

