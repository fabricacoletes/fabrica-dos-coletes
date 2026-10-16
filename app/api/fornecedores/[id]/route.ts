import {ensureFornecedorSchema} from "@/lib/ensure-fornecedor-schema";
import { db } from "@/lib/db";
import { formatPhone } from "@/lib/phone";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body?.nome_razao_social?.trim()) {
    return Response.json({ ok: false, erro: "Nome / razão social é obrigatório." }, { status: 400 });
  }
  await ensureFornecedorSchema();
  const updated=await db.query(
    `UPDATE fornecedores SET
      nome_razao_social=$1, nome_fantasia=$2, cpf_cnpj=$3, telefone=$4, whatsapp=$5,
      email=$6, contato=$7, cep=$8, logradouro=$9, numero=$10, complemento=$11,
      bairro=$12, cidade=$13, uf=$14, tipo=$15, observacoes=$16, ativo=$17, atualizado_em=now()
      WHERE id=$18 RETURNING id`,
    [
      body.nome_razao_social.trim(), body.nome_fantasia || null, body.cpf_cnpj || null,
      body.telefone ? formatPhone(body.telefone) : null, body.whatsapp ? formatPhone(body.whatsapp) : null, body.email || null, body.contato || null,
      body.cep || null, body.logradouro || null, body.numero || null, body.complemento || null,
      body.bairro || null, body.cidade || null, body.uf || null, body.tipo || null,
      body.observacoes || null, body.ativo !== false, id
    ]
  );
  if(!updated.rowCount)return Response.json({ok:false,erro:"Fornecedor não encontrado."},{status:404});
  return Response.json({ ok: true });
}

export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params,client=await db.connect();
 try{
  await client.query("BEGIN");await client.query("SET LOCAL lock_timeout='3s'");
  const supplier=await client.query("SELECT id FROM fornecedores WHERE id=$1 FOR UPDATE",[id]);
  if(!supplier.rowCount){await client.query("ROLLBACK");return Response.json({ok:false,erro:"Fornecedor não encontrado."},{status:404})}
  for(const table of ["movimentacoes_estoque","contas_pagar","xml_compras"]){
   const exists=await client.query("SELECT to_regclass($1) AS rel",[table]);
   if(!exists.rows[0].rel)continue;
   const linked=await client.query(`SELECT 1 FROM ${table} WHERE fornecedor_id=$1 LIMIT 1`,[id]);
   if(linked.rowCount){await client.query("ROLLBACK");return Response.json({ok:false,erro:"Este fornecedor possui movimentações vinculadas e não pode ser excluído."},{status:409})}
  }
  await client.query("DELETE FROM fornecedores WHERE id=$1",[id]);await client.query("COMMIT");
  return Response.json({ok:true});
 }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e}
 finally{client.release()}
}
