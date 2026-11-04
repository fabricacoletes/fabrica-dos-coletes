export function pedidoCatalogoAtivaIA(texto:unknown){
  return String(texto??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .trim().replace(/[.!?]+$/g,'').trim().replace(/\s+/g,' ')==='gostaria de conhecer o catalogo de produtos';
}

// This explicit fresh request starts a new AI journey even after human service
// or a delivered order. Ownership, customer history and the order remain intact.
export async function ativarIAPorPedidoCatalogo(db:any,threadId:string,mensagem:{tipo:string;texto:unknown;timestamp:unknown},agora=Date.now()){
  if(mensagem.tipo!=='TEXT'||!pedidoCatalogoAtivaIA(mensagem.texto))return null;
  const timestamp=Number(mensagem.timestamp)*1000;
  if(!Number.isFinite(timestamp)||timestamp<=0||timestamp>agora+5*60*1000||agora-timestamp>=24*60*60*1000)return null;
  const client=await db.connect();
  try{
    await client.query('BEGIN');
    const r=await client.query(`UPDATE whatsapp_threads t
      SET modo_atendimento='IA',aguardando_humano=false,status_atendimento='ABERTO',
          motivo_humano=NULL,erro_ia=NULL,atualizado_em=now()
      WHERE t.id=$1 AND t.ativo=true
        AND EXISTS(SELECT 1 FROM whatsapp_configuracao WHERE id=1
          AND automacao_ativa=true AND ia_24h=true AND fluxo_ia_ativo=true)
      RETURNING t.*`,[threadId]);
    if(r.rows[0])await client.query(`DELETE FROM whatsapp_thread_etiquetas w USING whatsapp_etiquetas e
      WHERE w.thread_id=$1 AND w.etiqueta_id=e.id AND e.nome='ATENDIMENTO HUMANIZADO'`,[threadId]);
    await client.query('COMMIT');
    return r.rows[0]??null;
  }catch(error){await client.query('ROLLBACK');throw error;}
  finally{client.release();}
}
