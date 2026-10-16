import { db } from "@/lib/db";
import { camposProduto } from "@/lib/produto-campos";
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
  // Migração de catálogo exige execução administrativa explícita; leitura não substitui produtos.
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
        CASE WHEN p.codigo ~ '^[0-9]{4}$' THEN p.codigo::int ELSE 99999 END,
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

  let campos:Record<string,unknown>;
  try{campos=await camposProduto(body,codigo,nome)}catch(error:any){return Response.json({ok:false,erro:error.message},{status:400})}
  const nomes=Object.keys(campos);
  const result=await db.query(
    `INSERT INTO produtos (${nomes.join(",")}) VALUES (${nomes.map((_,i)=>"$"+(i+1)).join(",")}) RETURNING id,codigo`,
    Object.values(campos)
  );

  return Response.json({ ok: true, ...result.rows[0] }, { status: 201 });
}
