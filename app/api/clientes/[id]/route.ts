import {escreverCliente,erroGravacaoCliente} from "@/lib/client-write";
import {clienteIdValido,validarCadastroCliente,validarPatchCliente} from "@/lib/client-validation";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";
import { formatPhone } from "@/lib/phone";
import { nomeOuNull, normalizarNomeCadastro } from "@/lib/commercial-name";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  try{await Promise.all([ensureClientPhotoSchema(),ensureCommercialNamesNormalized()])}catch(e){return erroGravacaoCliente(e)}
  const { id } = await context.params;
  if(!clienteIdValido(id))return Response.json({ok:false,erro:"Identificador de cliente inválido."},{status:400});
  const parsed=validarCadastroCliente(await request.json().catch(()=>null));
  if(!parsed.ok)return Response.json({ok:false,erro:parsed.erro},{status:400});
  const body=parsed.body;
  if(body.vendedor_padrao_id&&!(await db.query("SELECT id FROM vendedores WHERE id=$1",[body.vendedor_padrao_id])).rowCount)return Response.json({ok:false,erro:"Vendedor não encontrado."},{status:400});

  if (!body?.nome?.trim()) {
    return Response.json({ ok: false, erro: "Nome é obrigatório." }, { status: 400 });
  }

  let result;
  try{result=await escreverCliente(
    `UPDATE clientes SET
      tipo_pessoa=$1, nome=$2, cpf_cnpj=$3, email=$4, telefone=$5, whatsapp=$6,
      equipe_empresa=$7, vendedor_padrao_id=$8, endereco_tipo=$9, cep=$10,
      logradouro=$11, numero=$12, complemento=$13, bairro=$14, cidade=$15,
      uf=$16, observacoes=$17, foto_url=$18, recebe_campanhas=$19, ativo=$20, atualizado_em=now()
      WHERE id=$21 RETURNING id`,
    [
      body.tipo_pessoa || null,
      normalizarNomeCadastro(body.nome),
      body.cpf_cnpj || null,
      body.email || null,
      body.telefone ? formatPhone(body.telefone) : null,
      body.whatsapp ? formatPhone(body.whatsapp) : null,
      nomeOuNull(body.equipe_empresa),
      body.vendedor_padrao_id || null,
      body.endereco_tipo || null,
      body.cep || null,
      body.logradouro || null,
      body.numero || null,
      body.complemento || null,
      body.bairro || null,
      body.cidade || null,
      body.uf || null,
      body.observacoes || null,
      body.foto_url || null,
      body.ativo !== false,
      body.ativo !== false,
      id,
    ]
  );

  }catch(e){return erroGravacaoCliente(e)}
  if(!result.rowCount)return Response.json({ok:false,erro:"Cliente não encontrado."},{status:404});
  return Response.json({ ok: true });
}


export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  try{await ensureClientPhotoSchema()}catch(e){return erroGravacaoCliente(e)}
  const { id } = await context.params;
  if(!clienteIdValido(id))return Response.json({ok:false,erro:"Identificador de cliente inválido."},{status:400});


  const atual = await db.query("SELECT id FROM clientes WHERE id=$1 LIMIT 1",[id]);
  if(!atual.rowCount){
    return Response.json({ok:false,erro:"Cliente não encontrado."},{status:404});
  }
  const parsed=validarPatchCliente(await request.json().catch(()=>null));
  if(!parsed.ok)return Response.json({ok:false,erro:parsed.erro},{status:400});
  const body=parsed.body;
  if(body.vendedor_padrao_id&&!(await db.query("SELECT id FROM vendedores WHERE id=$1",[body.vendedor_padrao_id])).rowCount)return Response.json({ok:false,erro:"Vendedor não encontrado."},{status:400});

  try{
    const result=await escreverCliente(
      "UPDATE clientes SET vendedor_padrao_id=CASE WHEN $1 THEN $2::uuid ELSE vendedor_padrao_id END, ativo=CASE WHEN $3 THEN $4::boolean ELSE ativo END, recebe_campanhas=CASE WHEN $3 THEN $4::boolean ELSE recebe_campanhas END, atualizado_em=now() WHERE id=$5 RETURNING id",
      [Object.prototype.hasOwnProperty.call(body,"vendedor_padrao_id"),body.vendedor_padrao_id||null,Object.prototype.hasOwnProperty.call(body,"ativo"),body.ativo===true,id]
    );
    if(!result.rowCount)return Response.json({ok:false,erro:"Cliente não encontrado."},{status:404});
  }catch(e){return erroGravacaoCliente(e)}

  return Response.json({ok:true});
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;
  if(!clienteIdValido(id))return Response.json({ok:false,erro:"Identificador de cliente inválido."},{status:400});

  // A condição de ausência de vínculos participa do próprio DELETE.
  // A FK de processos protege contra inserções concorrentes no PostgreSQL.
  try {
    const removed=await escreverCliente(
      `DELETE FROM clientes AS c WHERE c.id=$1
       AND NOT EXISTS (SELECT 1 FROM processos WHERE cliente_id=c.id)
       RETURNING c.id`,[id]
    );
    if(removed.rowCount)return Response.json({ok:true});
    const existing=await db.query("SELECT id FROM clientes WHERE id=$1",[id]);
    if(!existing.rowCount)return Response.json({ok:false,erro:"Cliente não encontrado."},{status:404});
    return Response.json({ok:false,erro:"Este cliente possui orçamento ou venda vinculada e não pode ser excluído."},{status:409});
  }catch(error:unknown){
    if((error as {code?:string})?.code==="23503")return Response.json({ok:false,erro:"Este cliente possui vínculos e não pode ser excluído."},{status:409});
    return erroGravacaoCliente(error);
  }
}
