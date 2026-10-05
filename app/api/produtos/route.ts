import { db } from "@/lib/db";

async function proximoCodigo() {
  const result = await db.query(
    `SELECT COALESCE(MAX(codigo::int), 999) + 1 AS proximo
       FROM produtos
      WHERE codigo ~ '^[0-9]{4}

export async function GET(request: Request) {
  const url = new URL(request.url);

  if (url.searchParams.get("suggest") === "1") {
    return Response.json({ codigo: await proximoCodigo() });
  }

  const result = await db.query(
    `SELECT *
       FROM produtos
      ORDER BY criado_em DESC`
  );

  return Response.json({ produtos: result.rows });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  const nome = String(body?.nome ?? "").trim();
  let codigo = String(body?.codigo ?? "").trim().toUpperCase();

  if (!nome) {
    return Response.json({ ok: false, erro: "Nome do produto é obrigatório." }, { status: 400 });
  }

  if (!codigo) codigo = await proximoCodigo();

  const exists = await db.query(
    "SELECT 1 FROM produtos WHERE upper(codigo)=$1 LIMIT 1",
    [codigo]
  );

  if (exists.rowCount) {
    return Response.json({ ok: false, erro: "Este código de produto já está em uso." }, { status: 409 });
  }

  const preco = body.preco === "" || body.preco == null ? null : Number(body.preco);

  const result = await db.query(
    `INSERT INTO produtos (
      codigo, nome, tipo, tecido, publico, manga, tamanho, preco, unidade,
      ncm, cfop_padrao, cst_csosn, dados_fiscais, ativo
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
    RETURNING id, codigo`,
    [
      codigo,
      nome,
      body.tipo || null,
      body.tecido || null,
      body.publico || null,
      body.manga || null,
      body.tamanho || null,
      Number.isFinite(preco) ? preco : null,
      body.unidade || "UN",
      body.ncm || null,
      body.cfop_padrao || null,
      body.cst_csosn || null,
      body.dados_fiscais || {},
      body.ativo !== false,
    ]
  );

  return Response.json({ ok: true, ...result.rows[0] }, { status: 201 });
}
`
  );
  const n = Number(result.rows[0]?.proximo ?? 1000);
  return String(Math.min(Math.max(n, 1000), 9999)).padStart(4, "0");
}

export async function GET(request: Request) {
  const url = new URL(request.url);

  if (url.searchParams.get("suggest") === "1") {
    return Response.json({ codigo: await proximoCodigo() });
  }

  const result = await db.query(
    `SELECT *
       FROM produtos
      ORDER BY criado_em DESC`
  );

  return Response.json({ produtos: result.rows });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  const nome = String(body?.nome ?? "").trim();
  let codigo = String(body?.codigo ?? "").trim().toUpperCase();

  if (!nome) {
    return Response.json({ ok: false, erro: "Nome do produto é obrigatório." }, { status: 400 });
  }

  if (!codigo) codigo = await proximoCodigo();

  const exists = await db.query(
    "SELECT 1 FROM produtos WHERE upper(codigo)=$1 LIMIT 1",
    [codigo]
  );

  if (exists.rowCount) {
    return Response.json({ ok: false, erro: "Este código de produto já está em uso." }, { status: 409 });
  }

  const preco = body.preco === "" || body.preco == null ? null : Number(body.preco);

  const result = await db.query(
    `INSERT INTO produtos (
      codigo, nome, tipo, tecido, publico, manga, tamanho, preco, unidade,
      ncm, cfop_padrao, cst_csosn, dados_fiscais, ativo
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
    RETURNING id, codigo`,
    [
      codigo,
      nome,
      body.tipo || null,
      body.tecido || null,
      body.publico || null,
      body.manga || null,
      body.tamanho || null,
      Number.isFinite(preco) ? preco : null,
      body.unidade || "UN",
      body.ncm || null,
      body.cfop_padrao || null,
      body.cst_csosn || null,
      body.dados_fiscais || {},
      body.ativo !== false,
    ]
  );

  return Response.json({ ok: true, ...result.rows[0] }, { status: 201 });
}
