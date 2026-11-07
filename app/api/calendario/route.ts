import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function GET(request: Request) {
  if (!await getSession()) return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const url = new URL(request.url);
  const inicio = url.searchParams.get("inicio");
  const fim = url.searchParams.get("fim");

  const params:any[] = [];
  const filtros = ["e.ativo=true", "(e.processo_id IS NULL OR p.status IS DISTINCT FROM 'ENTREGUE')", "(e.origem NOT IN ('ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') OR (p.ativo=true AND p.status <> 'CANCELADA'))"];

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
      p.equipe_empresa,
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
    db.query("SELECT id, nome FROM clientes WHERE ativo=true ORDER BY nome"),
    db.query("SELECT id, numero, equipe_empresa FROM processos WHERE ativo=true ORDER BY numero DESC LIMIT 300")
  ]);

  const atrasados=await db.query(`SELECT e.id,e.titulo,e.tipo,e.data_inicio,e.data_fim,e.descricao,
      e.origem,e.concluido,e.cliente_id,e.processo_id,c.nome AS cliente_nome,p.numero AS processo_numero,p.equipe_empresa,
      COALESCE((SELECT SUM(pi.quantidade) FROM processo_itens pi WHERE pi.processo_id=p.id),0) AS quantidade_pecas
    FROM eventos_calendario e JOIN processos p ON p.id=e.processo_id
    LEFT JOIN clientes c ON c.id=e.cliente_id
    WHERE e.ativo=true AND e.concluido=false AND p.ativo=true AND p.fase='VENDA'
      AND p.status IN ('LAYOUT_APROVACAO','PRENSA','COSTURA')
      AND e.origem IN ('ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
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
  if (!await getSession()) return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const body = await request.json().catch(() => null);

  if (!body?.titulo?.trim() || !body?.data_inicio) {
    return Response.json({ ok:false, erro:"Título e data são obrigatórios." }, { status:400 });
  }

  const result = await db.query(
    `INSERT INTO eventos_calendario (
      titulo, tipo, data_inicio, data_fim, descricao, cliente_id, processo_id,
      origem, concluido, ativo
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true)
    RETURNING id`,
    [
      body.titulo.trim(),
      body.tipo || "MANUAL",
      body.data_inicio,
      body.data_fim || null,
      body.descricao || null,
      body.cliente_id || null,
      body.processo_id || null,
      "MANUAL",
      Boolean(body.concluido),
    ]
  );

  return Response.json({ ok:true, id:result.rows[0].id }, { status:201 });
}


