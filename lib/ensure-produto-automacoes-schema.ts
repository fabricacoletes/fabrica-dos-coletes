import { db } from "@/lib/db";

const AUTOMACOES_INICIAIS = [
  ["1000","COLETES","QUANTIDADE_TAMANHOS",false,false,true,false,"Somente tamanhos."],
  ["1010","COLETES","QUANTIDADE_TAMANHOS",false,false,true,false,"Somente tamanhos."],
  ["1020","COLETES","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],
  ["1030","COLETES","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],
  ["1040","COLETES","QUANTIDADE_TAMANHOS",false,false,true,false,"Somente tamanhos."],
  ["1050","COLETES","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],
  ["1060","COLETES","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],

  ["1200","CAMISETAS","QUANTIDADE_TAMANHOS",false,false,true,false,"Somente tamanhos."],
  ["1210","CAMISETAS","QUANTIDADE_TAMANHOS",false,false,true,false,"Somente quantidade e tamanhos."],
  ["1220","CAMISETAS","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],
  ["1230","CAMISETAS","QUANTIDADE_TAMANHOS",false,false,true,false,"Somente tamanhos."],
  ["1240","CAMISETAS","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],

  ["1400","SHORTS","QUANTIDADE_NUMEROS_TAMANHOS",false,true,true,false,"Coletar somente tamanho e número. Nunca pedir nome. Pode reaproveitar tamanho e número da lista da camisa."],
  ["1410","SHORTS","QUANTIDADE_NUMEROS_TAMANHOS",false,true,true,false,"Coletar somente tamanho e número. Nunca pedir nome. Pode reaproveitar tamanho e número da lista da camisa."],
  ["1420","SHORTS","QUANTIDADE_NUMEROS_TAMANHOS",false,true,true,false,"Coletar somente tamanho e número. Nunca pedir nome. Pode reaproveitar tamanho e número da lista da camisa."],
  ["1430","SHORTS","QUANTIDADE_NUMEROS_TAMANHOS",false,true,true,false,"Coletar somente tamanho e número. Nunca pedir nome. Pode reaproveitar tamanho e número da lista da camisa."],

  ["1600","ABADAS","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],
  ["1610","ABADAS","QUANTIDADE_LISTA",true,false,true,false,"Coletar nome, tamanho e número de cada jogador."],

  ["1800","OUTROS","QUANTIDADE",false,false,false,false,"Meião infantil: perguntar somente quantidade."],
  ["1810","OUTROS","QUANTIDADE",false,false,false,false,"Meião adulto: perguntar somente quantidade."],
  ["1820","OUTROS","INTERNO",false,false,false,true,"Uso interno. Não oferecer no atendimento automático."],
  ["1830","OUTROS","INTERNO",false,false,false,true,"Adicionar automaticamente uma unidade para cada peça XG."],
  ["1840","OUTROS","INTERNO",false,false,false,true,"Adicionar automaticamente uma unidade para cada peça XGG."],
  ["1850","OUTROS","QUANTIDADE_TAMANHOS",false,false,true,false,"Perguntar quantidade e tamanhos. Não coletar nome nem número."],
  ["1860","OUTROS","INTERNO",false,false,false,true,"Uso interno. Não oferecer no atendimento automático."],
  ["1870","OUTROS","INTERNO",false,false,false,true,"Uso interno. Não oferecer no atendimento automático."],
  ["1880","OUTROS","MEDIDAS",false,false,false,false,"Perguntar largura e comprimento; aceitar metros ou centímetros e calcular m²."]
] as const;

let pronto=false;

export async function ensureProdutoAutomacoesSchema(){
  if(pronto)return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS produto_automacoes (
      produto_id uuid PRIMARY KEY REFERENCES produtos(id) ON DELETE CASCADE,
      categoria text NOT NULL,
      tipo_coleta text NOT NULL,
      personalizacao boolean NOT NULL DEFAULT false,
      reaproveita_lista boolean NOT NULL DEFAULT false,
      adicional_xg_xgg boolean NOT NULL DEFAULT false,
      uso_interno boolean NOT NULL DEFAULT false,
      regra_especial text,
      ativo boolean NOT NULL DEFAULT true,
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.query(`
    UPDATE produto_automacoes pa
       SET tipo_coleta='QUANTIDADE_NUMEROS_TAMANHOS',
           personalizacao=false,
           reaproveita_lista=true,
           regra_especial='Coletar somente tamanho e número. Nunca pedir nome. Pode reaproveitar tamanho e número da lista da camisa.',
           atualizado_em=now()
      FROM produtos p
     WHERE p.id=pa.produto_id
       AND p.codigo IN ('1400','1410','1420','1430')
  `);

  for(const [codigo,categoria,tipoColeta,personalizacao,reaproveitaLista,adicionalXgXgg,usoInterno,regraEspecial] of AUTOMACOES_INICIAIS){
    await db.query(`
      INSERT INTO produto_automacoes
        (produto_id,categoria,tipo_coleta,personalizacao,reaproveita_lista,adicional_xg_xgg,uso_interno,regra_especial,ativo)
      SELECT
        p.id,$2,$3,$4,$5,$6,$7,$8,true
      FROM produtos p
      WHERE p.codigo=$1 AND p.ativo=true
      ON CONFLICT (produto_id) DO NOTHING
    `,[codigo,categoria,tipoColeta,personalizacao,reaproveitaLista,adicionalXgXgg,usoInterno,regraEspecial]);
  }

  pronto=true;
}
