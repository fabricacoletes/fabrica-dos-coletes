import { db } from "@/lib/db";
import { calcularDataPrevistaEntrega } from "@/lib/prazo";

export async function GET(request: Request) {
  const automaticos=await db.query(`
    SELECT
      e.id,
      p.id AS processo_id,
      p.data_aprovacao_layout,
      p.data_inicio_producao,
      p.prazo_dias_uteis
    FROM eventos_calendario e
    JOIN processos p ON p.id=e.processo_id
    WHERE e.ativo=true
      AND e.origem='ENTREGA_AUTOMATICA'
      AND p.ativo=true
      AND p.fase='VENDA'
  `);

  for(const item of automaticos.rows){
    const base=item.data_aprovacao_layout||item.data_inicio_producao;
    if(!base)continue;
    const data=calcularDataPrevistaEntrega(new Date(base),8);
    if(!data)continue;
    const dataInicio=data+"T12:00:00-03:00";
    await db.query(`
      UPDATE eventos_calendario
         SET data_inicio=$1::timestamptz,
             atualizado_em=now()
       WHERE id=$2
         AND data_inicio IS DISTINCT FROM $1::timestamptz
    `,[dataInicio,item.id]);
    await db.query(`
      UPDATE processos
         SET data_prevista_entrega=$1::date,
             prazo_dias_uteis=8,
             atualizado_em=now()
       WHERE id=$2
         AND (
           data_prevista_entrega IS DISTINCT FROM $1::date
           OR prazo_dias_uteis IS DISTINCT FROM 8
         )
    `,[data,item.processo_id]);
  }

  const url = new URL(request.url);
  const inicio = url.searchParams.get("inicio");
  const fim = url.searchParams.get("fim");

  const params:any[] = [];
  const filtros = ["e.ativo=true"];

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
      CASE
        WHEN e.origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') THEN
          COALESCE(
            NULLIF(BTRIM(p.equipe_empresa),''),
            'Pedido #' || p.numero::text || ' - ' || COALESCE(NULLIF(BTRIM(c.nome),''),'Cliente')
          )
        ELSE e.titulo
      END AS titulo,
      e.tipo, e.data_inicio, e.data_fim, e.descricao,
      e.origem, e.concluido, e.cliente_id, e.processo_id,
      c.nome AS cliente_nome,
      p.numero AS processo_numero,
      p.equipe_empresa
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

  return Response.json({
    eventos: result.rows,
    clientes: clientes.rows,
    processos: processos.rows,
  });
}

export async function POST(request: Request) {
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
      body.origem || "MANUAL",
      Boolean(body.concluido),
    ]
  );

  return Response.json({ ok:true, id:result.rows[0].id }, { status:201 });
}
