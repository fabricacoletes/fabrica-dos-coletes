export function instanteMensagemWhatsapp(timestamp:unknown):string|null{
 const value=String(timestamp??'');
 if(!/^\d{9,12}$/.test(value))return null;
 const date=new Date(Number(value)*1000);
 return Number.isFinite(date.getTime())?date.toISOString():null;
}

/** Chamar somente após INSERT de mensagem nova, nunca no recebimento de duplicatas. */
export async function reabrirConversaComMensagemNova(db:any,thread:any,timestamp:unknown){
 if(thread.ativo!==false)return false;
 const instant=instanteMensagemWhatsapp(timestamp);
 if(!instant)return false;
 const result=await db.query(`UPDATE whatsapp_threads t
  SET ativo=true,modo_atendimento='AGUARDANDO',status_atendimento='ABERTO',
      aguardando_humano=false,motivo_humano=NULL,atualizado_em=now()
  WHERE t.id=$1 AND t.ativo=false AND (
   (t.conversa_excluida_em IS NOT NULL AND $2::timestamptz>=t.conversa_excluida_em) OR
   (t.conversa_excluida_em IS NULL AND $2::timestamptz>COALESCE((SELECT reiniciado_em FROM whatsapp_fluxo_estados_experimentais WHERE thread_id=t.id),t.criado_em)))
  RETURNING id`,[thread.id,instant]);
 if(result.rowCount!==1)return false;
 thread.ativo=true;thread.modo_atendimento='AGUARDANDO';thread.status_atendimento='ABERTO';thread.aguardando_humano=false;
 return true;
}

