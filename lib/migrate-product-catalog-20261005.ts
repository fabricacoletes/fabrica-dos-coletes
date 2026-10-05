import { db } from "@/lib/db";

const CHAVE="catalogo_produtos_2026_10_05_v1";

const NOVOS_PRODUTOS=[
  ["1000","COLETE FACE ÚNICA BRANCA COM ELÁSTICO SEM PERSONALIZAÇÃO","TAM. P AO GG","UN",20],
  ["1010","COLETE FACE ÚNICA ELÁSTICO COLORIDO SEM PERSONALIZAÇÃO","TAM. P AO GG","UN",25],
  ["1020","COLETE FACE ÚNICA COLORIDO PERSONALIZAÇÃO COM ELÁSTICO","TAM. P AO GG","UN",30],
  ["1030","COLETE FACE ÚNICA SUBLIMAÇÃO COM ELÁSTICO TOTAL","TAM. P AO GG","UN",35],
  ["1040","COLETE DUPLA FACE COLORIDO SEM PERSONALIZAÇÃO","TAM. P AO GG","UN",35],
  ["1050","COLETE DUPLA FACE COLORIDO PERSONALIZAÇÃO","TAM. P AO GG","UN",50],
  ["1060","COLETE DUPLA FACE SUBLIMAÇÃO TOTAL","TAM. P AO GG","UN",65],

  ["1200","CAMISETA REGATA COLORIDA SEM PERSONALIZAÇÃO","TAM. P AO GG","UN",25],
  ["1210","CAMISETA REGATA BRANCA LISA","TAM. P AO GG","UN",20],
  ["1220","CAMISETA REGATA SUBLIMAÇÃO TOTAL","TAM. P AO GG","UN",45],
  ["1230","CAMISETA MANGA COLORIDA SEM PERSONALIZAÇÃO","TAM. P AO GG","UN",40],
  ["1240","CAMISETA MANGA SUBLIMAÇÃO TOTAL","TAM. P AO GG","UN",55],

  ["1400","SHORT SIMPLES COLORIDO SEM PERSONALIZAÇÃO","TAM. P AO GG","UN",35],
  ["1410","SHORT SIMPLES SUBLIMAÇÃO TOTAL","TAM. P AO GG","UN",50],
  ["1420","SHORT DUPLA FACE COLORIDO SEM PERSONALIZAÇÃO","TAM. P AO GG","UN",55],
  ["1430","SHORT DUPLA FACE SUBLIMAÇÃO TOTAL","TAM. P AO GG","UN",65],

  ["1600","ABADÁ COLORIDO PERSONALIZADO EM PRETO","TAM. P AO GG","UN",25],
  ["1610","ABADÁ SUBLIMAÇÃO TOTAL","TAM. P AO GG","UN",35],

  ["1800","MEIÃO","INFANTIL","UN",20],
  ["1810","MEIÃO","ADULTO","UN",25],
  ["1820","ADICIONAL SOB MEDIDA",null,"UN",32],
  ["1830","ADICIONAL XG","TAMANHO XG","UN",8],
  ["1840","ADICIONAL XGG","TAMANHO XGG","UN",16],
  ["1850","CAMISA JUIZ","TAM. P AO GG","UN",90],
  ["1860","CONSERTO COLETE",null,"UN",25],
  ["1870","CRIAÇÃO DE LAYOUT",null,"UN",150],
  ["1880","BANDEIRA",null,"M²",200]
] as const;

export async function migrarCatalogoProdutos20261005(){
  await db.query(`
    CREATE TABLE IF NOT EXISTS catalogo_migracoes(
      chave text PRIMARY KEY,
      executado_em timestamptz NOT NULL DEFAULT now()
    )
  `);

  const feita=await db.query("SELECT 1 FROM catalogo_migracoes WHERE chave=$1",[CHAVE]);
  if(feita.rowCount)return;

  const client=await db.connect();
  try{
    await client.query("BEGIN");

    const antigos=await client.query("SELECT id,codigo FROM produtos");

    for(const produto of antigos.rows){
      const vinculos=await client.query(`
        SELECT
          (SELECT count(*) FROM processo_itens WHERE produto_id=$1) +
          (SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=$1) AS total
      `,[produto.id]);

      if(Number(vinculos.rows[0]?.total??0)>0){
        const codigoLegado=("LEGACY-"+produto.id).slice(0,40);
        await client.query(
          "UPDATE produtos SET codigo=$1,ativo=false,atualizado_em=now() WHERE id=$2",
          [codigoLegado,produto.id]
        );
      }else{
        await client.query("DELETE FROM produtos WHERE id=$1",[produto.id]);
      }
    }

    for(const [codigo,nome,tamanho,unidade,preco] of NOVOS_PRODUTOS){
      await client.query(`
        INSERT INTO produtos(
          codigo,nome,tipo,tecido,publico,manga,tamanho,preco,unidade,
          ncm,cfop_padrao,cst_csosn,dados_fiscais,ativo
        )
        VALUES($1,$2,NULL,NULL,NULL,NULL,$3,$4,$5,NULL,NULL,NULL,'{}'::jsonb,true)
      `,[codigo,nome,tamanho,preco,unidade]);
    }

    await client.query("INSERT INTO catalogo_migracoes(chave) VALUES($1)",[CHAVE]);
    await client.query("COMMIT");
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }finally{
    client.release();
  }
}
