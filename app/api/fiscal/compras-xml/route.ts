export const runtime = "nodejs";

import { mkdir, writeFile } from "fs/promises";
import path from "path";
import crypto from "crypto";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensurePurchaseXmlSchema } from "@/lib/ensure-purchase-xml-schema";
import { parseNfeXml, scoreProduto } from "@/lib/xml-nfe";

const BASE="/data/uploads/xml-compras";

function digits(v:any){return String(v??"").replace(/\D/g,"");}

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensurePurchaseXmlSchema();

  const [compras,produtos]=await Promise.all([
    db.query(`
      SELECT
        cx.id,cx.chave_acesso,cx.numero_nfe,cx.serie,cx.data_emissao,
        cx.fornecedor_nome,cx.fornecedor_cnpj,cx.fornecedor_dados,cx.valor_total,cx.status,
        cx.importado_em,cx.confirmado_em,f.nome_razao_social AS fornecedor_cadastrado
      FROM compras_xml cx
      LEFT JOIN fornecedores f ON f.id=cx.fornecedor_id
      ORDER BY cx.importado_em DESC
      LIMIT 200
    `),
    db.query("SELECT id,codigo,nome,unidade FROM produtos WHERE ativo=true ORDER BY nome,codigo")
  ]);

  return Response.json({compras:compras.rows,produtos:produtos.rows});
}

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensurePurchaseXmlSchema();

  const form=await request.formData();
  const file=form.get("xml");

  if(!(file instanceof File)){
    return Response.json({ok:false,erro:"Selecione o arquivo XML da NF-e."},{status:400});
  }

  if(file.size>10*1024*1024){
    return Response.json({ok:false,erro:"O XML não pode ultrapassar 10 MB."},{status:400});
  }

  const xml=await file.text();
  let dados;
  try{
    dados=parseNfeXml(xml);
  }catch{
    return Response.json({ok:false,erro:"Não foi possível interpretar este XML de NF-e."},{status:400});
  }

  if(!dados.chave_acesso || !dados.itens.length){
    return Response.json({ok:false,erro:"O arquivo não contém uma NF-e válida com itens."},{status:400});
  }

  const duplicada=await db.query("SELECT id FROM compras_xml WHERE chave_acesso=$1 LIMIT 1",[dados.chave_acesso]);
  if(duplicada.rowCount){
    return Response.json({ok:false,erro:"Esta NF-e já foi importada.",id:duplicada.rows[0].id},{status:409});
  }

  const [fornecedores,produtos]=await Promise.all([
    db.query("SELECT id,nome_razao_social,cpf_cnpj FROM fornecedores WHERE ativo=true"),
    db.query("SELECT id,codigo,nome,unidade FROM produtos WHERE ativo=true")
  ]);

  const fornecedor=fornecedores.rows.find((f:any)=>digits(f.cpf_cnpj)===dados.fornecedor_cnpj)??null;

  const client=await db.connect();
  try{
    await client.query("BEGIN");

    const id=crypto.randomUUID();
    await mkdir(BASE,{recursive:true});
    const safeName=id+".xml";
    const xmlPath=path.join(BASE,safeName);
    await writeFile(xmlPath,Buffer.from(xml,"utf8"));

    await client.query(
      `INSERT INTO compras_xml
        (id,chave_acesso,numero_nfe,serie,data_emissao,fornecedor_cnpj,fornecedor_nome,
         fornecedor_dados,fornecedor_id,valor_total,xml_nome,xml_path,status,importado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'AGUARDANDO_CONFERENCIA',$13)`,
      [
        id,dados.chave_acesso,dados.numero_nfe,dados.serie,dados.data_emissao,
        dados.fornecedor_cnpj,dados.fornecedor_nome,dados.fornecedor_dados,fornecedor?.id??null,
        dados.valor_total,file.name,xmlPath,session.userId
      ]
    );

    for(const item of dados.itens){
      let best:any=null;
      let bestScore=0;

      for(const produto of produtos.rows){
        const score=scoreProduto(item,produto);
        if(score>bestScore){bestScore=score;best=produto;}
      }

      if(bestScore<35){best=null;bestScore=0;}

      await client.query(
        `INSERT INTO compras_xml_itens
          (compra_xml_id,codigo_fornecedor,descricao_fornecedor,ncm,cfop,unidade,
           quantidade,valor_unitario,valor_total,produto_sugerido_id,confianca_sugestao)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,item.codigo_fornecedor,item.descricao_fornecedor,item.ncm,item.cfop,item.unidade,
          item.quantidade,item.valor_unitario,item.valor_total,best?.id??null,bestScore
        ]
      );
    }

    await client.query("COMMIT");
    return Response.json({
      ok:true,id,
      fornecedor_encontrado:Boolean(fornecedor),
      itens:dados.itens.length,
      status:"AGUARDANDO_CONFERENCIA"
    },{status:201});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível importar o XML."},{status:400});
  }finally{
    client.release();
  }
}
