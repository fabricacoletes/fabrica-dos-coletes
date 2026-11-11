import {db} from '@/lib/db';
import {ensureWhatsappInboxSchema} from '@/lib/ensure-whatsapp-inbox-schema';
import {ensureWhatsappOwnershipSchema} from '@/lib/whatsapp-ownership';
import {garantirEstadoFluxo} from '@/lib/whatsapp-flow-experimental-state';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function failure(message:string,status=409){return Object.assign(new Error(message),{status});}
async function worker(phone:string,confirmation?:string){
  const base=String(process.env.WHATSAPP_PROFILE_SERVICE_URL||'').replace(/\/$/,'');
  const token=String(process.env.WHATSAPP_RECOVERY_TOKEN||'');
  if(!base||token.length<32)throw failure('A conexão do WhatsApp não está configurada para excluir conversas.',503);
  let r:Response;
  try{r=await fetch(base+'/chat-delete/'+(confirmation?'confirm':'preview'),{
    method:'POST',headers:{'Content-Type':'application/json','x-recovery-token':token},
    body:JSON.stringify({phone,confirmation}),cache:'no-store',signal:AbortSignal.timeout(45000)
  });}catch{throw failure('O WhatsApp não confirmou a operação. Confira a conversa no aparelho antes de tentar novamente. O histórico do sistema foi preservado.',503);}
  const d=await r.json().catch(()=>({}));
  if(!r.ok||d.ok!==true){
    const messages:Record<string,string>={
      HISTORICO_INDISPONIVEL:'O WhatsApp conectado ainda não disponibilizou o histórico desta conversa para conferência. Abra a conversa no WhatsApp Web ou no aparelho conectado, aguarde a sincronização e tente novamente. Nenhuma conversa foi excluída pelo sistema.',
      EXCLUSAO_INDISPONIVEL:'A conexão atual do WhatsApp não disponibilizou a função de excluir conversas. O histórico do sistema foi preservado.',
      CONFIRMACAO_OU_CONEXAO_INVALIDA:'A confirmação expirou ou a conexão do WhatsApp foi alterada. Abra a confirmação novamente. O histórico do sistema foi preservado.',
      SEM_SESSAO:'O WhatsApp conectado está indisponível. Reconecte antes de excluir.',
      CONVERSA_NAO_CARREGADA:'Esta conversa não foi localizada no WhatsApp conectado. Abra ou sincronize a conversa no WhatsApp Web e tente novamente.',
      CONVERSA_AMBIGUA:'Há mais de uma conversa para este número. A exclusão foi bloqueada.',
      CONVERSA_ATUALIZADA:'A conversa mudou ou recebeu uma mensagem nova. Confira o histórico e abra a confirmação novamente.'
    };
    throw failure(messages[d.reason]||'Não foi possível confirmar a exclusão no WhatsApp. Abra a confirmação novamente. O histórico do sistema foi preservado.');
  }
  return d;
}
async function thread(query:any,id:string,lock=false){
  if(!uuid.test(id))throw failure('Conversa inválida.',400);
  const t=(await query.query(`SELECT id,wa_id,nome,ativo FROM whatsapp_threads WHERE id=$1 ${lock?'FOR UPDATE':''}`,[id])).rows[0];
  if(!t||!t.ativo)throw failure('Conversa não encontrada ou já excluída.',404);
  if(!/^\d{10,15}$/.test(t.wa_id))throw failure('Telefone da conversa inválido.',400);
  return t;
}
async function latest(query:any,id:string){
  return (await query.query(`SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL ORDER BY criado_em DESC,id DESC LIMIT 1`,[id])).rows[0]?.id||null;
}
export async function prepararExclusaoConversa(id:string){
  await ensureWhatsappInboxSchema();
  const t=await thread(db,id);
  const ultima_mensagem_id=await latest(db,id);
  const result=await worker(t.wa_id);
  if(typeof result.confirmation!=='string'||!/^\d{10,15}$/.test(result.account))throw failure('O WhatsApp não retornou uma confirmação válida.');
  return {ok:true,confirmation:result.confirmation,conta:result.account,wa_id:t.wa_id,ultima_mensagem_id};
}
export async function excluirConversaConectada(id:string,usuarioId:string,body:any){
  if(body.confirmar!==true||typeof body.confirmation!=='string'||body.confirmation.length>3000||!Object.hasOwn(body,'ultima_mensagem_id'))throw failure('Confirme a exclusão da conversa.',400);
  await ensureWhatsappInboxSchema();
  await ensureWhatsappOwnershipSchema();
  await garantirEstadoFluxo();
  const c=await db.connect();
  let excluidaNoWhatsapp=false;
  try{
    await c.query('BEGIN');
    // Mesmo mutex do executor da IA: não excluir durante uma resposta em andamento.
    const lock=await c.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS ok',['fluxo-publicado:'+id]);
    if(!lock.rows[0]?.ok)throw failure('A IA está processando esta conversa. Aguarde terminar antes de excluir.');
    const t=await thread(c,id,true);
    if((await latest(c,id))!==body.ultima_mensagem_id)throw failure('Chegou uma mensagem ou a conversa foi alterada. Confira e abra a confirmação novamente.');
    const corte=new Date(Math.floor(Date.now()/1000)*1000).toISOString();
    const result=await worker(t.wa_id,body.confirmation);
    if(result.deleted!==true||result.phone!==t.wa_id)throw failure('O WhatsApp não confirmou a exclusão desta conversa.');
    excluidaNoWhatsapp=true;
    await c.query(`UPDATE whatsapp_thread_mensagens SET excluido_em=COALESCE(excluido_em,clock_timestamp()),excluido_por=COALESCE(excluido_por,$2::uuid) WHERE thread_id=$1`,[id,usuarioId]);
    await c.query(`UPDATE whatsapp_threads SET ativo=false,modo_atendimento='AGUARDANDO',status_atendimento='ENCERRADO',
      atendimento_encerrado=true,nao_lidas=0,ultima_mensagem=NULL,ultima_mensagem_em=NULL,
      resumo_ia=NULL,erro_ia=NULL,dados_coletados='{}'::jsonb,conversa_excluida_em=$3::timestamptz,conversa_excluida_por=$2,
      atualizado_em=now() WHERE id=$1`,[id,usuarioId,corte]);
    await c.query(`UPDATE whatsapp_fluxo_estados_experimentais SET bloco_atual=NULL,aguardando_cliente=false,
      reiniciado_em=$2::timestamptz,atualizado_em=now() WHERE thread_id=$1`,[id,corte]);
    await c.query('COMMIT');
    return {ok:true,excluida_no_whatsapp:true};
  }catch(error){
    await c.query('ROLLBACK').catch(()=>{});
    if(excluidaNoWhatsapp)throw failure('O WhatsApp confirmou a exclusão, mas o sistema não conseguiu concluir a atualização. Atualize a página e informe o suporte antes de tentar novamente.',500);
    throw error;
  }finally{c.release();}
}
