import { db } from "@/lib/db";
import { migrarCatalogoProdutos20261005 } from "@/lib/migrate-product-catalog-20261005";
import { ensureProdutoAutomacoesSchema } from "@/lib/ensure-produto-automacoes-schema";

async function proximoCodigo() {
  const result = await db.query(
    `SELECT COALESCE(MAX(codigo::int), 999) + 1 AS proximo
       FROM produtos
      WHERE codigo ~ '^[0-9]{4}$'`
  );
  const n = Number(result.rows[0]?.proximo ?? 1000);
  return String(Math.min(Math.max(n, 1000), 9999)).padStart(4, "0");
}

export async function GET(request: Request) {
  await migrarCatalogoProdutos20261005();
  await ensureProdutoAutomacoesSchema();
  const url = new URL(request.url);

  if (url.searchParams.get("suggest") === "1") {
    return Response.json({ codigo: await proximoCodigo() });
  }

  const result = await db.query(
    `SELECT
        p.*,
        (pa.produto_id IS NOT NULL) AS automacao_configurada,
        pa.categoria AS automacao_categoria,
        pa.tipo_coleta AS automacao_tipo_coleta,
        COALESCE(pa.personalizacao,false) AS automacao_personalizacao,
        COALESCE(pa.reaproveita_lista,false) AS automacao_reaproveita_lista,
        COALESCE(pa.adicional_xg_xgg,false) AS automacao_adicional_xg_xgg,
        COALESCE(pa.uso_interno,false) AS automacao_uso_interno,
        pa.regra_especial AS automacao_regra_especial,
        COALESCE(pa.ativo,false) AS automacao_ativa,
        CASE
          WHEN pa.produto_id IS NULL THEN 'NAO_CONFIGURADA'
          WHEN pa.uso_interno=true THEN 'USO_INTERNO'
          WHEN pa.ativo=true THEN 'CONFIGURADA'
          ELSE 'INATIVA'
        END AS automacao_status
       FROM produtos p
       LEFT JOIN produto_automacoes pa ON pa.produto_id=p.id
      WHERE p.ativo=true
      ORDER BY
        CASE WHEN p.codigo ~ '^[0-9]{4}

  return Response.json({ produtos: result.rows });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  const nome = String(body?.nome ?? "").trim();
  let codigo = String(body?.codigo ?? "").trim();

  if (!nome) {
    return Response.json({ ok: false, erro: "Nome do produto é obrigatório." }, { status: 400 });
  }

  if (!codigo) codigo = await proximoCodigo();

  if (!/^[0-9]{4}$/.test(codigo)) {
    return Response.json({ ok: false, erro: "O código deve ter exatamente 4 números." }, { status: 400 });
  }

  const exists = await db.query(
    "SELECT 1 FROM produtos WHERE codigo=$1 LIMIT 1",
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
 THEN p.codigo::int ELSE 99999 END,
        p.nome ASC`
  );

  return Response.json({ produtos: result.rows });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  const nome = String(body?.nome ?? "").trim();
  let codigo = String(body?.codigo ?? "").trim();

  if (!nome) {
    return Response.json({ ok: false, erro: "Nome do produto é obrigatório." }, { status: 400 });
  }

  if (!codigo) codigo = await proximoCodigo();

  if (!/^[0-9]{4}$/.test(codigo)) {
    return Response.json({ ok: false, erro: "O código deve ter exatamente 4 números." }, { status: 400 });
  }

  const exists = await db.query(
    "SELECT 1 FROM produtos WHERE codigo=$1 LIMIT 1",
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
