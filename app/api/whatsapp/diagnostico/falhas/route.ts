import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";

// Consulta apenas: usa os recibos já recebidos, sem enviar ou reenviar mensagens.
export async function GET(){
  if(!await getSession())return Response.json({erro:"Não autorizado."},{status:401});
  const r=await db.query(`
    WITH falhas AS (
      SELECT m.id,m.meta_message_id,m.criado_em,m.tipo,
        COALESCE(c.nome,t.nome,'Cliente') AS cliente,t.id AS conversa_id,
        v.nome AS vendedor,
        (SELECT max(i.criado_em) FROM whatsapp_thread_mensagens i
          WHERE i.thread_id=m.thread_id AND i.direcao='ENTRADA'
            AND i.criado_em<=m.criado_em AND i.excluido_em IS NULL) AS ultima_entrada
      FROM whatsapp_thread_mensagens m
      JOIN whatsapp_threads t ON t.id=m.thread_id
      LEFT JOIN clientes c ON c.id=t.cliente_id
      LEFT JOIN vendedores v ON v.id=m.enviado_por
      WHERE m.direcao='SAIDA' AND m.status='FALHA' AND m.excluido_em IS NULL
        AND m.criado_em>=now()-interval '3 days' AND t.ativo=true
      ORDER BY m.criado_em DESC LIMIT 50
    ), eventos AS (
      SELECT payload,criado_em FROM whatsapp_webhook_eventos
      WHERE criado_em>=now()-interval '4 days'
        AND jsonb_path_exists(payload,'$.entry[*].changes[*].value.statuses[*] ? (@.status == "failed")')
      ORDER BY criado_em DESC LIMIT 300
    ), recibos AS (
      SELECT s.valor,e.criado_em
      FROM eventos e
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.payload->'entry')='array' THEN e.payload->'entry' ELSE '[]'::jsonb END) AS ent(valor)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ent.valor->'changes')='array' THEN ent.valor->'changes' ELSE '[]'::jsonb END) AS ch(valor)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ch.valor->'value'->'statuses')='array' THEN ch.valor->'value'->'statuses' ELSE '[]'::jsonb END) AS s(valor)
      WHERE s.valor->>'status'='failed'
    )
    SELECT DISTINCT ON (f.criado_em,f.id) f.id,f.cliente,f.conversa_id,f.vendedor,
      f.criado_em,f.tipo,f.ultima_entrada,
      r.valor->'errors'->0->>'code' AS codigo,
      left(r.valor->'errors'->0->>'title',300) AS titulo,
      left(COALESCE(r.valor->'errors'->0->'error_data'->>'details',r.valor->'errors'->0->>'message'),700) AS detalhe
    FROM falhas f LEFT JOIN recibos r ON r.valor->>'id'=f.meta_message_id
    ORDER BY f.criado_em DESC,f.id,r.criado_em DESC
  `);
  return Response.json({periodo_dias:3,limite:50,falhas:r.rows},{headers:{"Cache-Control":"no-store"}});
}
