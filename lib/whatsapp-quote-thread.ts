// A conversa do WhatsApp pertence ao cliente e pode atender vários orçamentos.
// O vínculo processo_id é apenas uma referência opcional ao pedido mais recente.
export async function localizarConversaOrcamento(db:any,processoId:string,clienteId:string|null,whatsapp:string|null){
  const resultado=await db.query(`
    SELECT t.id,t.wa_id,t.phone_number_id
      FROM whatsapp_threads t
     WHERE t.ativo=true
       AND (
         t.processo_id=$1
         OR ($2::uuid IS NOT NULL AND t.cliente_id=$2::uuid)
         OR (
           t.cliente_id IS NULL
           AND LENGTH(regexp_replace(COALESCE($3,''),'[^0-9]','','g'))>=11
           AND RIGHT(regexp_replace(COALESCE(t.wa_id,''),'[^0-9]','','g'),11)=
               RIGHT(regexp_replace(COALESCE($3,''),'[^0-9]','','g'),11)
         )
       )
     ORDER BY
       CASE
         WHEN t.processo_id=$1 THEN 0
         WHEN t.cliente_id=$2::uuid AND
           RIGHT(regexp_replace(COALESCE(t.wa_id,''),'[^0-9]','','g'),11)=
           RIGHT(regexp_replace(COALESCE($3,''),'[^0-9]','','g'),11)
           THEN 1
         WHEN t.cliente_id=$2::uuid THEN 2
         ELSE 3
       END,
       t.ultima_mensagem_em DESC NULLS LAST,
       t.atualizado_em DESC NULLS LAST
     LIMIT 1
  `,[processoId,clienteId,whatsapp||""]);
  return resultado.rows[0]??null;
}
