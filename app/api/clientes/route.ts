import {validarCadastroCliente} from "@/lib/client-validation";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";
import { formatPhone } from "@/lib/phone";
import { nomeOuNull, normalizarNomeCadastro } from "@/lib/commercial-name";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";

export async function GET() {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await Promise.all([ensureClientPhotoSchema(),ensureCommercialNamesNormalized()]);
  const [clientes, vendedores] = await Promise.all([
    db.query(`
      SELECT c.*, v.nome AS vendedor_nome
      FROM clientes c
      LEFT JOIN vendedores v ON v.id = c.vendedor_padrao_id
      ORDER BY c.criado_em DESC
    `),
    db.query(`
      SELECT id, nome
      FROM vendedores
      WHERE ativo = true
      ORDER BY nome
    `)
  ]);

  return Response.json({
    clientes: clientes.rows,
    vendedores: vendedores.rows,
  });
}

export async function POST(request: Request) {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureClientPhotoSchema();
  const parsed=validarCadastroCliente(await request.json().catch(()=>null));
  if(!parsed.ok)return Response.json({ok:false,erro:parsed.erro},{status:400});
  const body=parsed.body;
  if(body.vendedor_padrao_id&&!(await db.query("SELECT id FROM vendedores WHERE id=$1",[body.vendedor_padrao_id])).rowCount)return Response.json({ok:false,erro:"Vendedor não encontrado."},{status:400});

  if (!body?.nome?.trim()) {
    return Response.json({ ok: false, erro: "Nome é obrigatório." }, { status: 400 });
  }

  const result = await db.query(
    `INSERT INTO clientes (
      tipo_pessoa, nome, cpf_cnpj, email, telefone, whatsapp, equipe_empresa,
      vendedor_padrao_id, endereco_tipo, cep, logradouro, numero, complemento,
      bairro, cidade, uf, observacoes, foto_url, recebe_campanhas, ativo
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20
    ) RETURNING id`,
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
    ]
  );

  return Response.json({ ok: true, id: result.rows[0].id }, { status: 201 });
}
