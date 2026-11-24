import {salvarCompromisso} from "@/lib/calendar-event-save";
import {notificarMaterialEmLoja} from "@/lib/material-em-loja-notification";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function GET(request: Request) {
  if (!await getSession()) return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const url = new URL(request.url);
  const inicio = url.searchParams.get("inicio");
  const fim = url.searchParams.get("fim");

  const params:any[] = [];
  const filtros = ["e.ativo=true", "(e.processo_id IS NULL OR p.status IS NULL OR p.status NOT IN ('MATERIAL_EM_LOJA','ENTREGUE','CANCELADA'))", "(e.origem IS NULL OR e.origem NOT IN ('DIGITACAO_PEDIDO','ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') OR (p.ativo=true AND p.status <> 'CANCELADA'))"];

  if (inicio) {
    params.push(inicio);
    filtros.push(`e.data_inicio >= $${params.length}::timestamptz`);
  }

  if (fim) {
    params.push(fim);
    filtros.push(`e.data_inicio < $${params.length}::timestamptz`);
  }

  const result = await db.query(
    `
    SELECT
      e.id,
      e.titulo,
      e.tipo, e.data_inicio, e.data_fim, e.descricao,
      e.origem, e.concluido, e.cliente_id, e.processo_id,
      c.nome AS cliente_nome,
      p.numero AS processo_numero,
      p.equipe_empresa,p.status AS processo_status,p.fase AS processo_fase,
      COALESCE((SELECT SUM(pi.quantidade) FROM processo_itens pi WHERE pi.processo_id=p.id),0) AS quantidade_pecas
    FROM eventos_calendario e
    LEFT JOIN clientes c ON c.id=e.cliente_id
    LEFT JOIN processos p ON p.id=e.processo_id
    WHERE ${filtros.join(" AND ")}
    ORDER BY e.data_inicio
    `,
    params
  );

  const [clientes, processos] = await Promise.all([
    db.query("SELECT id,nome,equipe_empresa,whatsapp,telefone FROM clientes WHERE ativo=true ORDER BY nome"),
    db.query("SELECT id,numero,equipe_empresa,fase,status,cliente_id,forma_pagamento,valor_total,valor_pago,reposicao,prazo_dias_uteis,(to_jsonb(processos)->>'valor_entrada_acordado') AS valor_entrada_acordado FROM processos WHERE ativo=true ORDER BY numero DESC")
  ]);

  const atrasados=await db.query(`SELECT e.id,e.titulo,e.tipo,e.data_inicio,e.data_fim,e.descricao,
      e.origem,e.concluido,e.cliente_id,e.processo_id,c.nome AS cliente_nome,p.numero AS processo_numero,p.equipe_empresa,p.status AS processo_status,p.fase AS processo_fase,
      COALESCE((SELECT SUM(pi.quantidade) FROM processo_itens pi WHERE pi.processo_id=p.id),0) AS quantidade_pecas
    FROM eventos_calendario e JOIN processos p ON p.id=e.processo_id
    LEFT JOIN clientes c ON c.id=e.cliente_id
    WHERE e.ativo=true AND e.concluido=false AND p.ativo=true AND p.fase='VENDA'
      AND p.status IN ('DIGITACAO','LAYOUT_APROVACAO','PRENSA','COSTURA')
      AND e.origem IN ('DIGITACAO_PEDIDO','ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
      AND (e.data_inicio AT TIME ZONE 'America/Bahia')::date < (now() AT TIME ZONE 'America/Bahia')::date
    ORDER BY e.data_inicio,e.id`);

  return Response.json({
    eventos: result.rows,
    clientes: clientes.rows,
    processos: processos.rows,
    atrasados: atrasados.rows,
  });
}

export async function POST(request: Request) {
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  try{
    const resultado=await salvarCompromisso(await request.json(),session.userId);
    const aviso=resultado.avisoMaterial?await notificarMaterialEmLoja(resultado.processo_id!,session.userId,session.nome).catch(()=>({ok:false})):null;
    return Response.json({...resultado,aviso_retirada:aviso},{status:201});
  }catch(e:any){return Response.json({ok:false,erro:e.message||"Não foi possível criar o compromisso."},{status:e.status||400});}
}
