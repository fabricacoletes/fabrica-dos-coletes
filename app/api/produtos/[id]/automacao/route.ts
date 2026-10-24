import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureProdutoAutomacoesSchema } from "@/lib/ensure-produto-automacoes-schema";

const CATEGORIAS=new Set(["COLETES","CAMISETAS","SHORTS","ABADAS","OUTROS"]);
const TIPOS=new Set(["QUANTIDADE","QUANTIDADE_TAMANHOS","QUANTIDADE_NUMEROS_TAMANHOS","QUANTIDADE_LISTA","MEDIDAS","INTERNO"]);

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureProdutoAutomacoesSchema();

  const {id}=await context.params;
  const r=await db.query(`
    SELECT
      pa.*,
      p.codigo,
      p.nome
    FROM produtos p
    LEFT JOIN produto_automacoes pa ON pa.produto_id=p.id
    WHERE p.id=$1
    LIMIT 1
  `,[id]);

  if(!r.rowCount)return Response.json({ok:false,erro:"Produto não encontrado."},{status:404});
  return Response.json({ok:true,automacao:r.rows[0]});
}

export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureProdutoAutomacoesSchema();

  const {id}=await context.params;
  const body=await request.json().catch(()=>null);
  const categoria=String(body?.categoria??"").trim().toUpperCase();
  const tipoColeta=String(body?.tipo_coleta??"").trim().toUpperCase();

  if(!CATEGORIAS.has(categoria)){
    return Response.json({ok:false,erro:"Selecione uma categoria válida."},{status:400});
  }
  if(!TIPOS.has(tipoColeta)){
    return Response.json({ok:false,erro:"Selecione um tipo de coleta válido."},{status:400});
  }

  const produto=await db.query("SELECT id FROM produtos WHERE id=$1 AND ativo=true LIMIT 1",[id]);
  if(!produto.rowCount)return Response.json({ok:false,erro:"Produto não encontrado."},{status:404});

  // Nome/número da estampa são opcionais: a negativa explícita do cliente
  // deve encerrar essas perguntas, sem impedir a coleta de tamanho/quantidade.
  const regraInformada=String(body?.regra_especial??"").trim();
  const regraSemEstampa="Nome e número na estampa são opcionais. Se o cliente informar que não deseja nome ou número, não solicitar esses campos novamente e continuar com quantidade, tamanho e demais dados necessários.";
  const coletaDeLista=["QUANTIDADE_LISTA","QUANTIDADE_NUMEROS_TAMANHOS"].includes(tipoColeta);
  const regraFinal=coletaDeLista&&!/nome e n[uú]mero.*opcionais/i.test(regraInformada)
    ?[regraInformada,regraSemEstampa].filter(Boolean).join("\\n")
    :regraInformada;
  const usoInterno=tipoColeta==="INTERNO" || Boolean(body?.uso_interno);
  const r=await db.query(`
    INSERT INTO produto_automacoes
      (produto_id,categoria,tipo_coleta,personalizacao,reaproveita_lista,adicional_xg_xgg,uso_interno,regra_especial,ativo,atualizado_em)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
    ON CONFLICT (produto_id) DO UPDATE SET
      categoria=EXCLUDED.categoria,
      tipo_coleta=EXCLUDED.tipo_coleta,
      personalizacao=EXCLUDED.personalizacao,
      reaproveita_lista=EXCLUDED.reaproveita_lista,
      adicional_xg_xgg=EXCLUDED.adicional_xg_xgg,
      uso_interno=EXCLUDED.uso_interno,
      regra_especial=EXCLUDED.regra_especial,
      ativo=EXCLUDED.ativo,
      atualizado_em=now()
    RETURNING *
  `,[
    id,
    categoria,
    tipoColeta,
    Boolean(body?.personalizacao),
    Boolean(body?.reaproveita_lista),
    Boolean(body?.adicional_xg_xgg),
    usoInterno,
    regraFinal||null,
    body?.ativo!==false
  ]);

  return Response.json({ok:true,automacao:r.rows[0]});
}
