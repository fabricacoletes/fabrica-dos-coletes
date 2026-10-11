import { getSession } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { formatPhone } from "@/lib/phone";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const nome = String(body?.nome ?? "").trim();
  const usuario = String(body?.usuario ?? "").trim().toLowerCase();

  if (!nome || !usuario) {
    return Response.json({ ok: false, erro: "Nome e usuário são obrigatórios." }, { status: 400 });
  }

  const exists = await db.query(
    "SELECT 1 FROM vendedores WHERE lower(usuario)=$1 AND id<>$2 LIMIT 1",
    [usuario, id]
  );
  if (exists.rowCount) {
    return Response.json({ ok: false, erro: "Este usuário já está cadastrado." }, { status: 409 });
  }

  if (body.senha) {
    const senhaHash = await bcrypt.hash(String(body.senha), 12);
    await db.query(
      `UPDATE vendedores SET
        usuario=$1, nome=$2, telefone=$3, whatsapp=$4, email=$5, ativo=$6,
        senha_hash=$7, atualizado_em=now()
       WHERE id=$8`,
      [usuario, nome, body.telefone ? formatPhone(body.telefone) : null, body.whatsapp ? formatPhone(body.whatsapp) : null, body.email || null, body.ativo !== false, senhaHash, id]
    );
  } else {
    await db.query(
      `UPDATE vendedores SET
        usuario=$1, nome=$2, telefone=$3, whatsapp=$4, email=$5, ativo=$6,
        atualizado_em=now()
       WHERE id=$7`,
      [usuario, nome, body.telefone ? formatPhone(body.telefone) : null, body.whatsapp ? formatPhone(body.whatsapp) : null, body.email || null, body.ativo !== false, id]
    );
  }

  return Response.json({ ok: true });
}
