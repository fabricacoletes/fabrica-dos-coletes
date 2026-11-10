/** Put actionable technical failures in the existing human queue, without
 * sending a message or taking over a newer/manual conversation. */
export async function encaminharFalhaFluxoParaEquipe(db:any,threadId:string,mensagemId:string,motivo:string,somenteSemSaida=false){
 if(/mudou|interrompida|sendo processado|já reservada/i.test(motivo))return false;
 const result=await db.query(`WITH pausa AS (
  UPDATE whatsapp_threads t SET erro_ia=$3,modo_atendimento='AGUARDANDO',
   aguardando_humano=true,status_atendimento='AGUARDANDO_HUMANO',
   motivo_humano='Falha técnica no atendimento automático; continuar com o cliente',atualizado_em=now()
  WHERE t.id=$1 AND t.ativo=true AND t.modo_atendimento='IA'
   AND COALESCE(t.aguardando_humano,false)=false
   AND $2=(SELECT m.id FROM whatsapp_thread_mensagens m
    WHERE m.thread_id=t.id AND m.direcao='ENTRADA' AND m.excluido_em IS NULL
    ORDER BY m.criado_em DESC,m.id DESC LIMIT 1)
   AND (NOT $4::boolean OR $2=(SELECT m.id FROM whatsapp_thread_mensagens m
    WHERE m.thread_id=t.id AND m.excluido_em IS NULL ORDER BY m.criado_em DESC,m.id DESC LIMIT 1))
  RETURNING t.id
 ), etiqueta AS (
  INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
   SELECT 'ATENDIMENTO HUMANIZADO','#64748B',true WHERE EXISTS(SELECT 1 FROM pausa)
  ON CONFLICT(nome) DO UPDATE SET ativo=true RETURNING id
 ), vinculada AS (
  INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
   SELECT pausa.id,etiqueta.id FROM pausa CROSS JOIN etiqueta
  ON CONFLICT DO NOTHING
 ) SELECT id FROM pausa`,[threadId,mensagemId,motivo,somenteSemSaida]);
 return result.rows.length>0;
}
