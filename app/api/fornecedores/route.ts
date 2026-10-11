import { ensureHomologacaoCadastrosSchema } from "@/lib/ensure-homologacao-cadastros-schema";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatPhone } from "@/lib/phone";

export async function GET() {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureHomologacaoCadastrosSchema();
  const result = await db.query(`SELECT * FROM fornecedores ORDER BY criado_em DESC`);
  return Response.json({ fornecedores: result.rows });
}

export async function POST(request: Request) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureHomologacaoCadastrosSchema();
  const body = await request.json().catch(() => null);
  if (!body?.nome_razao_social?.trim()) {
    return Response.json({ ok: false, erro: "Nome / razão social é obrigatório." }, { status: 400 });
  }
  const result = await db.query(
    `INSERT INTO fornecedores (nome_razao_social, nome_fantasia, cpf_cnpj, telefone, whatsapp, email, contato, cep, logradouro, numero, complemento, bairro, cidade, uf, tipo, observacoes, ativo)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
    [
      body.nome_razao_social.trim(), body.nome_fantasia || null, body.cpf_cnpj || null,
      body.telefone ? formatPhone(body.telefone) : null, body.whatsapp ? formatPhone(body.whatsapp) : null, body.email || null, body.contato || null,
      body.cep || null, body.logradouro || null, body.numero || null, body.complemento || null,
      body.bairro || null, body.cidade || null, body.uf || null, body.tipo || null,
      body.observacoes || null, body.ativo !== false
    ]
  );
  return Response.json({ ok: true, id: result.rows[0].id }, { status: 201 });
}