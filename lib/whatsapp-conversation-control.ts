import {db} from "@/lib/db";
import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
import {processarMensagemIA} from "@/lib/whatsapp-ai";
export async function assinaturaHistorico(id:string){
 const r=await db.query(`SELECT count(*)::int total,md5(COALESCE(string_agg(id::text||direcao||COALESCE(texto,''),'|' ORDER BY criado_em,id),'')) assinatura FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL`,[id]);return r.rows[0];
}
export async function controlarIaConversa(id:string,ativo:boolean,interpretar=processarMensagemIA){
 await ensureWhatsappInboxSchema();
 const paused=await db.query(`UPDATE whatsapp_threads SET modo_atendimento='HUMANO',ia_pausada_manual=true,ia_controle_versao=ia_controle_versao+1,ia_resposta_retomada=NULL,ia_historico_analisado=NULL,atualizado_em=now() WHERE id=$1 AND ativo=true RETURNING ia_controle_versao`,[id]);
 if(!paused.rowCount)throw Error("Conversa ativa não encontrada.");
 if(!ativo)return {ok:true,ativo:false};
 const version=paused.rows[0].ia_controle_versao,before=await assinaturaHistorico(id);
 const result=await interpretar(id,"Retomada manual: leia todo o histórico disponível e os dados anteriores. Retome a próxima etapa pendente do fluxograma publicado, sem repetir perguntas já respondidas. Não interprete esta instrução como aceite do cliente, pagamento, aprovação ou autorização de orçamento.",{retomada:true});
 if(!result)throw Error("IA indisponível; conversa permanece pausada.");
 const c=await db.connect();try{
  await c.query("BEGIN");const locked=await c.query("SELECT ia_controle_versao FROM whatsapp_threads WHERE id=$1 AND ativo=true FOR UPDATE",[id]);
  const after=await assinaturaHistorico(id);
  if(locked.rows[0]?.ia_controle_versao!==version||after.assinatura!==before.assinatura)throw Error("Conversa mudou durante a análise; retome novamente com o histórico atualizado.");
  await c.query(`UPDATE whatsapp_threads SET status_atendimento=CASE WHEN $3 THEN 'AGUARDANDO_HUMANO' ELSE 'ABERTO' END,modo_atendimento=$2,ia_pausada_manual=$3,resumo_ia=$4,dados_coletados=COALESCE(dados_coletados,'{}'::jsonb)||$5::jsonb,ia_resposta_retomada=$6,ia_historico_analisado=$7,aguardando_humano=$3,motivo_humano=$8,erro_ia=NULL,atualizado_em=now() WHERE id=$1`,[id,result.precisa_humano?"HUMANO":"IA",result.precisa_humano,String(result.resumo||""),JSON.stringify(result.dados_coletados||{}),result.resposta||null,before.total,result.motivo_humano||null]);
  await c.query("COMMIT");return {ok:true,ativo:!result.precisa_humano,mensagens_analisadas:before.total,resposta_preparada:result.resposta,limite:"Contexto e próxima resposta preparados. Este controle não envia mensagens nem executa operações comerciais; Chave Geral e Fluxo IA globais continuam obrigatórios."};
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
