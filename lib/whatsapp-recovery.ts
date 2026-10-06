import { db } from "@/lib/db";

export async function mapearConversasParadasPorFluxoAntigo(){
  const r=await db.query(`
    WITH ultima AS (
      SELECT DISTINCT ON (m.thread_id)
        m.thread_id,m.id,m.direcao,m.texto,m.criado_em,m.enviado_por
      FROM whatsapp_thread_mensagens m
      ORDER BY m.thread_id,m.criado_em DESC,m.id DESC
    )
    SELECT
      t.id AS thread_id,
      COALESCE(c.nome,t.nome,t.wa_id) AS cliente,
      t.wa_id,
      p.id AS processo_id,
      p.numero,
      p.fase,
      p.status,
      u.id AS ultima_mensagem_id,
      u.texto AS ultima_mensagem,
      u.criado_em AS ultima_mensagem_em
    FROM whatsapp_threads t
    JOIN ultima u ON u.thread_id=t.id
    JOIN processos p ON p.id=t.processo_id AND p.ativo=true
    LEFT JOIN clientes c ON c.id=t.cliente_id
    WHERE t.ativo=true
      AND t.modo_atendimento='IA'
      AND COALESCE(t.aguardando_humano,false)=false
      AND p.fase='ORCAMENTO'
      AND u.direcao='SAIDA'
      AND u.enviado_por IS NULL
      AND u.criado_em < now()-interval '2 minutes'
      AND (
        u.texto ILIKE '%ficará com o vendedor%'
        OR u.texto ILIKE '%vendedor para continuidade%'
        OR u.texto ILIKE '%se houver alguma observação%'
        OR u.texto ILIKE '%se quiser, também posso anotar%'
        OR u.texto ILIKE '%se quiser, me diga também%'
        OR u.texto ILIKE '%caso eu precise de mais alguma informação%continuo falando%'
        OR u.texto ILIKE '%pode me enviar por aqui%'
        OR u.texto ILIKE '%quer me passar a quantidade e o nome do time%'
      )
    ORDER BY u.criado_em DESC
    LIMIT 200
  `);

  const resumo=r.rows.map((x:any)=>({
    threadId:x.thread_id,
    cliente:x.cliente,
    pedido:x.numero,
    status:x.status,
    ultimaMensagemEm:x.ultima_mensagem_em,
    trecho:String(x.ultima_mensagem||"").slice(0,180)
  }));

  console.info("[whatsapp-recovery-audit]",JSON.stringify({
    total:resumo.length,
    conversas:resumo
  }));

  return resumo;
}
