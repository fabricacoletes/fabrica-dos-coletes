import {db} from '@/lib/db';
import {textoOriginalRecebido} from '@/lib/whatsapp-unsupported';
export async function recuperarConteudoMensagem(id:string,conferencia?:{texto:string;usuarioId:string}){
 const row=(await db.query(`SELECT m.*,t.wa_id FROM whatsapp_thread_mensagens m JOIN whatsapp_threads t ON t.id=m.thread_id
  WHERE m.id=$1 AND m.direcao='ENTRADA' AND m.excluido_em IS NULL AND t.ativo=true`,[id])).rows[0];
 if(!row)return Response.json({ok:false,erro:'Mensagem não encontrada.'},{status:404});
 if(!['UNSUPPORTED','UNKNOWN'].includes(row.tipo))return Response.json({ok:true,jaDisponivel:true});
 const raw=row.raw_json||{};
 let texto=textoOriginalRecebido(raw),prova:any={origem:'WEBHOOK_ORIGINAL'};
 if(conferencia){
  if(typeof conferencia.texto!=='string'||!conferencia.texto.trim()||conferencia.texto.length>20000)return Response.json({ok:false,erro:'Informe o texto original conferido.'},{status:400});
  texto=conferencia.texto;prova={origem:'CONFERENCIA_MANUAL_WHATSAPP_WEB',usuario_id:conferencia.usuarioId};
 }
 if(!texto){
  const phone=String(raw.from||'').replace(/\D/g,''),timestamp=Number(raw.timestamp);
  if(!phone||phone!==String(row.wa_id).replace(/\D/g,'')||!Number.isSafeInteger(timestamp)||timestamp<=0)
   return Response.json({ok:false,erro:'O registro original não tem remetente e horário suficientes para localizar a mensagem sem confundi-la com outra.'},{status:409});
  const base=String(process.env.WHATSAPP_PROFILE_SERVICE_URL||'').replace(/\/$/,'');
  const token=process.env.WHATSAPP_RECOVERY_TOKEN;
  if(!base||!token)return Response.json({ok:false,erro:'Recuperação pelo WhatsApp Web ainda não está configurada.'},{status:503});
  try{
   const response=await fetch(base+'/recover-message',{method:'POST',headers:{'Content-Type':'application/json','x-recovery-token':token},
    body:JSON.stringify({phone,timestamp}),signal:AbortSignal.timeout(60000),cache:'no-store'});
   const result=await response.json();const m=result.message;
   if(!response.ok||!result.ok||!m?.id||m.from!==phone||m.timestamp!==timestamp||typeof m.text!=='string'||!m.text.trim()||m.text.length>20000)
    return Response.json({ok:false,erro:result.reason==='AMBIGUA'?'Há mais de uma mensagem neste horário. A recuperação automática não foi aplicada.':
     'Não foi possível localizar um texto original único. Confira se a conexão do WhatsApp Web está ativa e se essa mensagem está disponível nela.'},{status:409});
   texto=m.text;prova={origem:'WHATSAPP_WEB_RECUPERACAO',id_web:m.id,remetente:phone,timestamp};
  }catch{return Response.json({ok:false,erro:'A conexão do WhatsApp Web não respondeu. O histórico foi preservado.'},{status:503});}
 }
 const changed=await db.query(`UPDATE whatsapp_thread_mensagens SET texto=$2,tipo='TEXT',
  raw_json=COALESCE(raw_json,'{}'::jsonb)||jsonb_build_object('recuperacao_conteudo',$3::jsonb)
  WHERE id=$1 AND tipo IN ('UNSUPPORTED','UNKNOWN') AND excluido_em IS NULL RETURNING thread_id`,[id,texto,JSON.stringify({...prova,recuperado_em:new Date().toISOString()})]);
 if(changed.rowCount)await db.query(`UPDATE whatsapp_threads t SET ultima_mensagem=$2 WHERE t.id=$1
  AND $3::uuid=(SELECT m.id FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id AND m.excluido_em IS NULL ORDER BY m.criado_em DESC,m.id DESC LIMIT 1)`,[row.thread_id,texto,id]);
 return Response.json({ok:true,recuperada:Boolean(changed.rowCount)});
}
