import {falharProdutoUI145} from "@/lib/homologacao-produtos-gravacao";
import {produtosUI144Read} from "@/lib/homologacao-produtos-leitura";
import {readQuoteBody,QuoteBodyTooLarge} from "@/lib/quote-body";
import {parseProductInput,productValues} from "@/lib/product-input";
import {ensureHomologacaoProdutosSchema} from "@/lib/ensure-homologacao-produtos-schema";
import { getSession } from "@/lib/auth";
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
  if(n>9999)throw Error("PRODUCT_CODES_EXHAUSTED");
  return String(Math.max(n,1000)).padStart(4,"0");
}

export async function GET(request: Request) {
  const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  try{
  const url=new URL(request.url),includeInactive=url.searchParams.get("inativos")==="1";
  // A homologação usa somente o catálogo fictício, sem migrar catálogo operacional.
  if(process.env.HOMOLOGACAO_ISOLADA==="SIM"){
    if(process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
    await ensureHomologacaoProdutosSchema();
    if(url.searchParams.get("suggest")==="1")return Response.json({codigo:await proximoCodigo()});
    const produtos=await db.query(`SELECT
        md5(to_jsonb(p)::text) AS versao,p.*,
        (pa.produto_id IS NOT NULL) AS automacao_configurada,
        pa.categoria AS automacao_categoria,
        pa.tipo_coleta AS automacao_tipo_coleta,
        (COALESCE(pa.personalizacao::text,'false')='true') AS automacao_personalizacao,
        (COALESCE(pa.reaproveita_lista::text,'false')='true') AS automacao_reaproveita_lista,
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
      WHERE (p.codigo LIKE 'TEST-%' OR p.codigo ~ '^[0-9]{4}$') AND (p.ativo=true OR $1::boolean)
      ORDER BY
        CASE WHEN p.codigo ~ '^[0-9]{4}$' THEN p.codigo::int ELSE 99999 END,
        p.nome ASC`,[includeInactive]);
    if(url.searchParams.get("fixture")==="UI144"){const step=await produtosUI144Read(session.userId);if(step===1)return Response.json({ok:false,erro:"Leitura fictícia temporariamente indisponível."},{status:503});if(step===2)return Response.json({});}
    return Response.json({produtos:produtos.rows});
  }

  await migrarCatalogoProdutos20261005();
  await ensureProdutoAutomacoesSchema();

  if (url.searchParams.get("suggest") === "1") {
    return Response.json({ codigo: await proximoCodigo() });
  }

  const result = await db.query(
    `SELECT
        md5(to_jsonb(p)::text) AS versao,p.*,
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
      WHERE (p.ativo=true OR $1::boolean)
      ORDER BY
        CASE WHEN p.codigo ~ '^[0-9]{4}$' THEN p.codigo::int ELSE 99999 END,
        p.nome ASC`, [includeInactive]
  );

  return Response.json({ produtos: result.rows });
  }catch(e){
   if((e as Error).message==="PRODUCT_CODES_EXHAUSTED")return Response.json({ok:false,erro:"Não há códigos disponíveis."},{status:409});
   return Response.json({ok:false,erro:"Não foi possível carregar os produtos. Tente novamente."},{status:503});
  }
}

export async function POST(request: Request) {
  const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  let p;
  try{p=parseProductInput(await readQuoteBody(request))}catch(e){return Response.json({ok:false,erro:e instanceof QuoteBodyTooLarge?"Dados do produto excedem o limite de 1 MB.":(e as Error).message},{status:e instanceof QuoteBodyTooLarge?413:400})}
  try{
   await ensureHomologacaoProdutosSchema();
   const codigo=p.codigo||await proximoCodigo();
   const result=await db.query(`INSERT INTO produtos(codigo,nome,tipo,tecido,publico,manga,tamanho,preco,unidade,ncm,cfop_padrao,cst_csosn,dados_fiscais,ativo) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,codigo`,productValues(p,codigo));
   if(await falharProdutoUI145(session.userId,result.rows[0].id,p.nome,false))return Response.json({ok:false,erro:"Resposta fictícia indisponível após cadastro."},{status:503});
   return Response.json({ok:true,...result.rows[0]},{status:201});
  }catch(e){
   if((e as {code?:string}).code==="23505"||(e as Error).message==="PRODUCT_CODES_EXHAUSTED")return Response.json({ok:false,erro:"Código de produto indisponível. Escolha outro código."},{status:409});
   return Response.json({ok:false,erro:"Não foi possível cadastrar o produto. Tente novamente."},{status:503});
  }
}

