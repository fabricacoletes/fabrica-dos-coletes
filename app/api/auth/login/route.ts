import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth";

async function ensureSystemUserFromEnv(prefix:string){
  const user=String(process.env[prefix+"_USER"]??"").trim().toLowerCase();
  const name=String(process.env[prefix+"_NAME"]??"").trim();
  const password=String(process.env[prefix+"_PASSWORD"]??"");
  if(!user||!name||!password)return;

  const exists=await db.query("SELECT id FROM vendedores WHERE lower(usuario)=$1 LIMIT 1",[user]);
  if(exists.rowCount)return;

  const senhaHash=await bcrypt.hash(password,12);
  await db.query(
    `INSERT INTO vendedores (usuario,senha_hash,nome,ativo)
     VALUES ($1,$2,$3,true)`,
    [user,senhaHash,name]
  );
}

async function ensureMetaReviewer(){
  const reviewerUser=String(process.env.META_REVIEWER_USER??"").trim().toLowerCase();
  const reviewerName=String(process.env.META_REVIEWER_NAME??"").trim();
  const reviewerPassword=String(process.env.META_REVIEWER_PASSWORD??"");
  if(!reviewerUser||!reviewerName||!reviewerPassword)return;

  const exists=await db.query("SELECT id FROM vendedores WHERE lower(usuario)=$1 LIMIT 1",[reviewerUser]);
  if(exists.rowCount)return;

  const senhaHash=await bcrypt.hash(reviewerPassword,12);
  await db.query(
    `INSERT INTO vendedores (usuario,senha_hash,nome,ativo)
     VALUES ($1,$2,$3,true)`,
    [reviewerUser,senhaHash,reviewerName]
  );
}

export async function POST(request: Request) {
  await Promise.all([
    ensureMetaReviewer(),
    ensureSystemUserFromEnv("VINICIUS")
  ]);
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
