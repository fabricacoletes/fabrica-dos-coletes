import {db} from "@/lib/db";
import {marcarMensagemLidaWhatsapp} from "@/lib/meta-whatsapp";

const emAndamento=new Map<string,Promise<{ok:boolean}>>();
/** A mensagem é o último recebimento realmente devolvido à tela, não uma chegada posterior. */
export async function sincronizarLeituraWhatsapp(threadId:string,mensagemId:string,phoneNumberId?:string|null){
 const key=threadId+":"+mensagemId;
 if(emAndamento.has(key))return emAndamento.get(key)!;
 const tarefa=(async()=>{
  try{
   const result=await db.query(`SELECT meta_message_id,raw_json->>'leitura_meta_sistema_em' AS lida
    FROM whatsapp_thread_mensagens WHERE id=$1 AND thread_id=$2 AND direcao='ENTRADA'
    AND excluido_em IS NULL AND criado_em>now()-interval '30 days'`,[mensagemId,threadId]);
   const m=result.rows[0];
   if(!m?.meta_message_id?.startsWith('wamid.')||m.lida)return {ok:true};
   await marcarMensagemLidaWhatsapp(m.meta_message_id,phoneNumberId);
   await db.query(`UPDATE whatsapp_thread_mensagens
    SET raw_json=COALESCE(raw_json,'{}'::jsonb)||jsonb_build_object('leitura_meta_sistema_em',now())
    WHERE id=$1 AND thread_id=$2 AND direcao='ENTRADA'`,[mensagemId,threadId]);
   return {ok:true};
  }catch{
   // Falha de rede não impede abrir o atendimento. A próxima visualização tenta de novo.
   console.warn('[whatsapp-read-receipt] Confirmação de leitura pendente.');
   return {ok:false};
  }
 })();
 emAndamento.set(key,tarefa);
 try{return await tarefa;}finally{emAndamento.delete(key);}
}
