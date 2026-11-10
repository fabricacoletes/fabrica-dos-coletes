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
      t.wa_id,
      t.phone_number_id,
      t.cliente_id,
      COALESCE(c.nome,t.nome,t.wa_id) AS cliente,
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
        OR u.texto ILIKE '%vou repassar sua solicitação para conferência com o vendedor%'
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
    conversas:resumo.length
  }));

  return r.rows;
}

// Legacy proactive recovery is retired. Incoming messages and explicit IA ON
// resume through executarRespostaPublicada, with the current order and cursor.
export async function recuperarConversasParadasPorFluxoAntigo(){
 return {ok:true,ignorado:'recuperacao_legada_desativada',mensagensEnviadas:0};
}

export async function auditarProcessoWhatsapp3000(){
  const r=await db.query(`
    SELECT
      p.id,p.numero,p.fase,p.status,p.equipe_empresa,p.valor_total,p.desconto_total,
      t.id AS thread_id,t.wa_id,t.dados_coletados,t.resumo_ia,
      COALESCE(json_agg(json_build_object(
        'id',pi.id,
        'produto_id',pi.produto_id,
        'descricao',pi.descricao,
        'quantidade',pi.quantidade,
        'valor_unitario',pi.valor_unitario,
        'subtotal',pi.subtotal
      ) ORDER BY pi.id) FILTER (WHERE pi.id IS NOT NULL),'[]'::json) AS itens
    FROM processos p
    LEFT JOIN whatsapp_threads t ON t.processo_id=p.id
    LEFT JOIN processo_itens pi ON pi.processo_id=p.id
    WHERE p.numero=3000 AND p.ativo=true
    GROUP BY p.id,t.id
    LIMIT 1
  `);
  console.info("[whatsapp-audit-3000]",JSON.stringify(r.rows[0]??null));
  return r.rows[0]??null;
}

