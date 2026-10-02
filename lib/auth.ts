import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

const SESSION_COOKIE = "fdc_session";

function getSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET não configurado");
  return new TextEncoder().encode(secret);
}

export async function createSession(payload: { userId: string; usuario: string; nome: string }) {
  const token = await new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getSecret());

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function getSession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getSecret());
    const session = payload as { userId: string; usuario: string; nome: string };

    const usuario = await db.query(
      "SELECT id, nome, usuario, ativo FROM vendedores WHERE id=$1 LIMIT 1",
      [session.userId]
    );

    if (!usuario.rowCount || !usuario.rows[0].ativo) {
      return null;
    }

    return {
      userId: usuario.rows[0].id as string,
      nome: usuario.rows[0].nome as string,
      usuario: usuario.rows[0].usuario as string,
    };
  } catch {
    return null;
  }
}
