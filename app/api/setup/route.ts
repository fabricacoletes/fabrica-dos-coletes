import bcrypt from "bcryptjs";
import { db } from "@/lib/db";

export async function POST(request: Request) {
  const count = await db.query("SELECT count(*)::int AS total FROM vendedores");
  if (count.rows[0].total > 0) {
    return Response.json({ ok: false, erro: "Configuração inicial já concluída." }, { status: 409 });
  }

  const body = await request.json().catch(() => null);
  const nome = String(body?.nome ?? "").trim();
  const usuario = String(body?.usuario ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");

  if (!nome || !usuario || !senha) {
    return Response.json({ ok: false, erro: "Preencha nome, usuário e senha." }, { status: 400 });
  }

  const senhaHash = await bcrypt.hash(senha, 12);

  await db.query(
    `INSERT INTO vendedores (nome, usuario, senha_hash, ativo)
     VALUES ($1, $2, $3, true)`,
    [nome, usuario, senhaHash]
  );

  return Response.json({ ok: true });
}
