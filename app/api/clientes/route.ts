import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import {ensureClientCadastroSchema,camposCadastroCliente} from "@/lib/client-cadastro";
import { db } from "@/lib/db";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";
import { formatPhone } from "@/lib/phone";
import { nomeOuNull, normalizarNomeCadastro } from "@/lib/commercial-name";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";

export async function GET() {
  await Promise.all([ensureClientPhotoSchema(),ensureCommercialNamesNormalized()]);
  const [clientes, vendedores] = await Promise.all([
    db.query(`
      SELECT c.*
      FROM clientes c
      ORDER BY c.nome, c.id
    `),
    db.query(`
      SELECT id, nome
      FROM vendedores
      WHERE ativo = true AND ${vendedorComercialSql()}
      ORDER BY nome
    `)
  ]);

  return Response.json({
    clientes: clientes.rows,
    vendedores: vendedores.rows,
  });
}

export async function POST(request:Request){
 const body=await request.json().catch(()=>null);
 if(!body?.nome?.trim())return Response.json({ok:false,erro:"Nome é obrigatório."},{status:400});
 await Promise.all([ensureClientPhotoSchema(),ensureClientCadastroSchema()]);
 const campos=camposCadastroCliente(body),nomes=Object.keys(campos);
 const result=await db.query(
  `INSERT INTO clientes (${nomes.join(",")}) VALUES (${nomes.map((_,i)=>"$"+(i+1)).join(",")}) RETURNING id`,
  Object.values(campos)
 );
 return Response.json({ok:true,id:result.rows[0].id},{status:201});
}
