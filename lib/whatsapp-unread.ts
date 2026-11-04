import {db} from "@/lib/db";

let reconciliando:Promise<number>|null=null;
let ultimaConferencia=0;
/** Successful replies acknowledge earlier inputs, including legacy counters and AI replies.
 * Use provider time for delayed echoes; keep later inputs and manual unread flags. */
export async function reconciliarConversasRespondidas():Promise<number>{
 if(reconciliando)return reconciliando;
 if(Date.now()-ultimaConferencia<5000)return 0;
 reconciliando=(async()=>{
  const r=await db.query(`WITH respondidas AS (
   SELECT t.id,t.nao_lidas AS original,saida.enviada_em,saida.registrada_em
   FROM whatsapp_threads t
   JOIN LATERAL (
    SELECT CASE WHEN COALESCE(m.raw_json->>'timestamp','') ~ '^[0-9]{1,12}$'
      THEN to_timestamp((m.raw_json->>'timestamp')::double precision) ELSE m.criado_em END AS enviada_em,m.criado_em AS registrada_em
    FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id AND m.direcao='SAIDA'
     AND m.excluido_em IS NULL AND m.status IN ('ENVIADA','ENTREGUE','LIDA')
     AND m.tipo NOT IN ('REACTION','REVOKE','UNSUPPORTED','UNKNOWN')
     AND m.meta_message_id IS NOT NULL
    ORDER BY enviada_em DESC,m.criado_em DESC,m.id DESC LIMIT 1
   ) saida ON true
   WHERE t.ativo=true AND t.nao_lidas>0
    AND COALESCE(t.dados_coletados->>'__nao_lida_manual','false')<>'true'
  ), restantes AS (
   SELECT r.id,r.original,count(m.id)::int AS quantidade FROM respondidas r
   LEFT JOIN whatsapp_thread_mensagens m ON m.thread_id=r.id AND m.direcao='ENTRADA' AND m.excluido_em IS NULL
    AND ((CASE WHEN COALESCE(m.raw_json->>'timestamp','') ~ '^[0-9]{1,12}$'
     THEN to_timestamp((m.raw_json->>'timestamp')::double precision) ELSE m.criado_em END)>=r.enviada_em
     OR (m.criado_em>=r.registrada_em AND (CASE WHEN COALESCE(m.raw_json->>'timestamp','') ~ '^[0-9]{1,12}$'
      THEN to_timestamp((m.raw_json->>'timestamp')::double precision) ELSE m.criado_em END)>=date_trunc('second',r.enviada_em)))
   GROUP BY r.id,r.original
  ) UPDATE whatsapp_threads t SET nao_lidas=LEAST(t.nao_lidas,r.quantidade)
   FROM restantes r WHERE t.id=r.id AND t.nao_lidas=r.original AND t.nao_lidas>r.quantidade
    AND COALESCE(t.dados_coletados->>'__nao_lida_manual','false')<>'true'
   RETURNING t.id`);
  ultimaConferencia=Date.now();
  if(r.rows.length)console.info('[whatsapp-read-replied]',JSON.stringify({corrigidas:r.rows.length}));
  return r.rows.length;
 })();
 try{return await reconciliando;}finally{reconciliando=null;}
}

export async function ultimaEntradaParaLeitura(threadId:string):Promise<string|null>{
 const r=await db.query(`SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1
  AND direcao='ENTRADA' AND excluido_em IS NULL ORDER BY criado_em DESC,id DESC LIMIT 1`,[threadId]);
 return r.rows[0]?.id||null;
}

/** A real Business app reply acknowledges only messages preceding its Meta time.
 * Delayed echoes never clear customer messages received after the reply. */
export async function marcarConversaLidaPorRespostaExterna(threadId:string,timestamp:unknown):Promise<number|null>{
 const segundos=Number(timestamp);
 if(!Number.isFinite(segundos)||segundos<=0||segundos*1000>Date.now()+300000)return null;
 const r=await db.query(`SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1
  AND direcao='ENTRADA' AND excluido_em IS NULL AND criado_em<to_timestamp($2::double precision)
  ORDER BY criado_em DESC,id DESC LIMIT 1`,[threadId,segundos]);
 if(!r.rows[0])return null;
 return marcarConversaLidaAte(threadId,r.rows[0].id);
}

/** Leitura compartilhada, limitada ao histórico realmente visto ou respondido.
 * Mensagens posteriores continuam pendentes; uma leitura de outro vendedor nunca é desfeita. */
export async function marcarConversaLidaAte(threadId:string,mensagemId:string|null):Promise<number>{
 const r=await db.query(`UPDATE whatsapp_threads t SET dados_coletados=CASE WHEN $2::uuid IS NOT NULL THEN COALESCE(t.dados_coletados,'{}'::jsonb)-'__nao_lida_manual' ELSE t.dados_coletados END,
  nao_lidas=LEAST(COALESCE(t.nao_lidas,0),(
  SELECT count(*)::int FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id
   AND m.direcao='ENTRADA' AND m.excluido_em IS NULL
   AND ($2::uuid IS NULL OR NOT EXISTS(SELECT 1 FROM whatsapp_thread_mensagens a WHERE a.id=$2 AND a.thread_id=t.id)
     OR (m.criado_em,m.id)>(SELECT a.criado_em,a.id FROM whatsapp_thread_mensagens a WHERE a.id=$2 AND a.thread_id=t.id))
 )) WHERE t.id=$1 RETURNING nao_lidas`,[threadId,mensagemId]);
 return Number(r.rows[0]?.nao_lidas||0);
}



