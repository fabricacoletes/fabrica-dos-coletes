import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const usuario = String(body?.usuario ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");

  if (!usuario || !senha) {
    return Response.json({ ok: false, erro: "Informe usuário e senha." }, { status: 400 });
  }

  const result = await db.query(
    `SELECT id, usuario, nome, senha_hash, ativo
       FROM vendedores
      WHERE lower(usuario) = $1
      LIMIT 1`,
    [usuario]
  );

  const vendedor = result.rows[0];

  if (!vendedor || !vendedor.ativo) {
    return Response.json({ ok: false, erro: "Usuário ou senha inválidos." }, { status: 401 });
  }

  const senhaValida = await bcrypt.compare(senha, vendedor.senha_hash);
  if (!senhaValida) {
    return Response.json({ ok: false, erro: "Usuário ou senha inválidos." }, { status: 401 });
  }

  await createSession({
    userId: vendedor.id,
    usuario: vendedor.usuario,
    nome: vendedor.nome,
  });

  return Response.json({ ok: true, nome: vendedor.nome });
}
