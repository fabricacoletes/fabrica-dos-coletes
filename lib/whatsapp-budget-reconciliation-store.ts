import {db} from '@/lib/db';
import {obterFluxoPublicadoParaIA} from '@/lib/whatsapp-flow-runtime';
import {garantirEstadoFluxo} from '@/lib/whatsapp-flow-experimental-state';
import {reconciliarDadosOrcamento} from '@/lib/whatsapp-budget-reconciliation';
/** Reconcilia sob bloqueio; devolve a âncora para continuar no executor publicado. */
export async function reconciliarOrcamentoVinculado(threadId:string){
 await garantirEstadoFluxo();
 const fluxo=await obterFluxoPublicadoParaIA(),c=await db.connect();
 try{
  await c.query('BEGIN');
  const lock=await c.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS ok',['fluxo-publicado:'+threadId]);
  if(!lock.rows[0]?.ok)throw Error('Atendimento em processamento; aguarde antes de retomar.');
  const thread=(await c.query(`SELECT t.*,cl.nome AS cliente_nome FROM whatsapp_threads t LEFT JOIN clientes cl ON cl.id=t.cliente_id WHERE t.id=$1 FOR UPDATE OF t`,[threadId])).rows[0];
  if(!thread||thread.modo_atendimento!=='IA'||thread.aguardando_humano)throw Error('Conversa com IA OFF ou em atendimento humano.');
  const processo=(await c.query('SELECT * FROM processos WHERE id=$1 FOR SHARE',[thread.processo_id])).rows[0];
  const itens=(await c.query('SELECT * FROM processo_itens WHERE processo_id=$1 ORDER BY id FOR SHARE',[thread.processo_id])).rows;
  const estado=(await c.query('SELECT * FROM whatsapp_fluxo_estados_experimentais WHERE thread_id=$1 FOR UPDATE',[threadId])).rows[0]||{};
  const mensagens=(await c.query(`SELECT id,direcao,tipo,texto,raw_json,enviado_por,criado_em,meta_message_id,status,nome_arquivo FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL ORDER BY criado_em,id`,[threadId])).rows;
  const resultado=reconciliarDadosOrcamento({fluxo,thread,processo,itens,mensagens,estado});
  const ultima=(await c.query('SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL ORDER BY criado_em DESC,id DESC LIMIT 1',[threadId])).rows[0];
  if(String(ultima?.id||'')!==String(mensagens.at(-1)?.id||''))throw Error('Histórico mudou durante a reconciliação; aguarde a mensagem atual.');
  // A publicação e a conversa precisam continuar iguais durante toda a leitura.
  const versao=(await c.query('SELECT publicado_em FROM whatsapp_fluxos WHERE id=1 FOR SHARE')).rows[0];
  if(new Date(versao?.publicado_em).getTime()!==new Date(fluxo.publicado_em!).getTime())throw Error('Publicação mudou durante a reconciliação.');
  if(!resultado.preservado){
   await c.query(`UPDATE whatsapp_threads SET dados_coletados=$2::jsonb,resumo_ia=$3,erro_ia=NULL,atualizado_em=now() WHERE id=$1`,[threadId,JSON.stringify(resultado.dados),resultado.coleta!.resumo]);
   await c.query(`INSERT INTO whatsapp_fluxo_estados_experimentais(thread_id,bloco_atual,aguardando_cliente,versao_publicada_em) VALUES($1,$2,true,$3) ON CONFLICT(thread_id) DO UPDATE SET bloco_atual=EXCLUDED.bloco_atual,aguardando_cliente=true,versao_publicada_em=EXCLUDED.versao_publicada_em,atualizado_em=now()`,[threadId,resultado.estado!.bloco_atual,fluxo.publicado_em]);
  }
  await c.query('COMMIT');
  const entrada=mensagens.filter((m:any)=>m.direcao==='ENTRADA').at(-1);
  return {enviada:false,aguardandoNovaMensagem:true,orcamentoVinculado:true,motivo:resultado.motivo,reconciliado:!resultado.preservado,
   retomada:!resultado.preservado&&entrada?{mensagemId:String(entrada.id),criadoEm:entrada.criado_em,historicoId:String(ultima.id)}:null};
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}

