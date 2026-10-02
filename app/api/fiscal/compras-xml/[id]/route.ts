import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensurePurchaseXmlSchema } from "@/lib/ensure-purchase-xml-schema";

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensurePurchaseXmlSchema();
  const {id}=await context.params;

  const [compra,itens,produtos,fornecedores]=await Promise.all([
    db.query(`
      SELECT cx.*, f.nome_razao_social AS fornecedor_cadastrado
      FROM compras_xml cx
      LEFT JOIN fornecedores f ON f.id=cx.fornecedor_id
      WHERE cx.id=$1 LIMIT 1
    `,[id]),
    db.query(`
      SELECT
        i.*,
        ps.codigo AS sugerido_codigo,ps.nome AS sugerido_nome,
        pc.codigo AS confirmado_codigo,pc.nome AS confirmado_nome
      FROM compras_xml_itens i
      LEFT JOIN produtos ps ON ps.id=i.produto_sugerido_id
      LEFT JOIN produtos pc ON pc.id=i.produto_confirmado_id
      WHERE i.compra_xml_id=$1
      ORDER BY i.id
    `,[id]),
    db.query("SELECT id,codigo,nome,unidade FROM produtos WHERE ativo=true ORDER BY nome,codigo"),
    db.query("SELECT id,nome_razao_social,cpf_cnpj FROM fornecedores WHERE ativo=true ORDER BY nome_razao_social")
  ]);

  if(!compra.rowCount)return Response.json({ok:false,erro:"Importação não encontrada."},{status:404});

  return Response.json({
    compra:compra.rows[0],
    itens:itens.rows,
    produtos:produtos.rows,
    fornecedores:fornecedores.rows
  });
}
