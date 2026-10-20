import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensurePurchaseXmlSchema } from "@/lib/ensure-purchase-xml-schema";

export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensurePurchaseXmlSchema();
  const {id}=await context.params;
  const body=await request.json().catch(()=>null);
  const vinculos=Array.isArray(body?.itens)?body.itens:[];

  const client=await db.connect();

  try{
    await client.query("BEGIN");

    const compra=await client.query(
      "SELECT * FROM compras_xml WHERE id=$1 FOR UPDATE",
      [id]
    );

    if(!compra.rowCount)throw new Error("Importação não encontrada.");
    if(compra.rows[0].status==="CONFIRMADA")throw new Error("Esta NF-e já foi confirmada.");

    const itens=await client.query(
      "SELECT * FROM compras_xml_itens WHERE compra_xml_id=$1 ORDER BY id FOR UPDATE",
      [id]
    );

    const mapa=new Map(vinculos.map((v:any)=>[String(v.item_id),String(v.produto_id??"")]));

    for(const item of itens.rows){
      const produtoId=mapa.get(String(item.id)) || item.produto_sugerido_id;
      if(!produtoId){
        throw new Error(`Selecione o produto correspondente ao item "${item.descricao_fornecedor}".`);
      }

      await client.query(
        "UPDATE compras_xml_itens SET produto_confirmado_id=$1 WHERE id=$2",
        [produtoId,item.id]
      );


    }

    await client.query(
      `UPDATE compras_xml SET
        status='CONFIRMADA',
        confirmado_por=$1,
        confirmado_em=now()
       WHERE id=$2`,
      [session.userId,id]
    );

    await client.query("COMMIT");
    return Response.json({ok:true,status:"CONFIRMADA"});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível confirmar a importação."},{status:400});
  }finally{
    client.release();
  }
}

