import {db} from "@/lib/db";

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


