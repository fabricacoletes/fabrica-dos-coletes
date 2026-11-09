// An explicit catalog request begins a fresh journey. Keep the history intact,
// but do not interpret data from an earlier journey as the current quote.
export async function lerJanelaColetaPublicada(db:any,threadId:string){
 const limite=await db.query(`SELECT NULLIF(GREATEST(
   COALESCE((SELECT reiniciado_em FROM whatsapp_fluxo_estados_experimentais WHERE thread_id=$1),'-infinity'::timestamptz),
   COALESCE((SELECT max(criado_em) FROM whatsapp_thread_mensagens
     WHERE thread_id=$1 AND direcao='ENTRADA' AND tipo='TEXT' AND excluido_em IS NULL
       AND regexp_replace(btrim(regexp_replace(btrim(translate(lower(texto),'á','a')),'[.!?]+$','')),'\\s+',' ','g')
         ='gostaria de conhecer o catalogo de produtos'),'-infinity'::timestamptz)
 ),'-infinity'::timestamptz) AS inicio`,[threadId]);
 const inicio=limite.rows[0]?.inicio?new Date(limite.rows[0].inicio).toISOString():null;
 const mensagens=await db.query(`SELECT id,meta_message_id,direcao,tipo,texto,raw_json FROM whatsapp_thread_mensagens
   WHERE thread_id=$1 AND direcao='ENTRADA' AND excluido_em IS NULL
     AND criado_em>=COALESCE($2::timestamptz,'-infinity'::timestamptz)
   ORDER BY criado_em DESC,id DESC LIMIT 61`,[threadId,inicio]);
 return {rows:mensagens.rows,inicio};
}
export function mesmaJanelaColeta(anterior:any,inicio:string|null){
 const salvo=anterior?.inicio_atendimento;
 return inicio===null?!salvo:Boolean(salvo)&&new Date(salvo).getTime()===new Date(inicio).getTime();
}
