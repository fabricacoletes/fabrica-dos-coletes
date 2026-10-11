import { ensureHomologacaoCadastrosSchema } from "@/lib/ensure-homologacao-cadastros-schema";
import { getSession } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { formatPhone } from "@/lib/phone";

export async function GET() {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureHomologacaoCadastrosSchema();
  const reviewerUser=String(process.env.META_REVIEWER_USER??"").trim().toLowerCase();
  const result = reviewerUser
    ? await db.query(
        "SELECT id, usuario, nome, telefone, whatsapp, email, foto_url, ativo, criado_em, atualizado_em FROM vendedores WHERE lower(usuario)<>$1 ORDER BY nome",
        [reviewerUser]
      )
    : await db.query(
        "SELECT id, usuario, nome, telefone, whatsapp, email, foto_url, ativo, criado_em, atualizado_em FROM vendedores ORDER BY nome"
      );
  return Response.json({ vendedores: result.rows });
}

export async function POST(request: Request) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureHomologacaoCadastrosSchema();
  const body = await request.json().catch(() => null);
  const nome = String(body?.nome ?? "").trim();
  const usuario = String(body?.usuario ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");

  if (!nome || !usuario || !senha) {
    return Response.json({ ok: false, erro: "Nome, usuário e senha são obrigatórios." }, { status: 400 });
  }

  const exists = await db.query("SELECT 1 FROM vendedores WHERE lower(usuario)=$1 LIMIT 1", [usuario]);
  if (exists.rowCount) {
    return Response.json({ ok: false, erro: "Este usuário já está cadastrado." }, { status: 409 });
  }

  const senhaHash = await bcrypt.hash(senha, 12);
  const result = await db.query(
    `INSERT INTO vendedores (usuario, senha_hash, nome, telefone, whatsapp, email, ativo)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [
      usuario, senhaHash, nome, body.telefone ? formatPhone(body.telefone) : null, body.whatsapp ? formatPhone(body.whatsapp) : null,
      body.email || null, body.ativo !== false
    ]
  );

  return Response.json({ ok: true, id: result.rows[0].id }, { status: 201 });
}
