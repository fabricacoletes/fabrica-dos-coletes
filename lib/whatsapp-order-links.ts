import {db} from '@/lib/db';
import {ETAPAS_PEDIDO,etapaPorStatus} from '@/lib/order-stage-names';
import {etiquetaStatusOrcamento} from '@/lib/quote-status-sync';
let ready:Promise<void>|null=null;
export async function ensureWhatsappOrderLinksSchema(){
 if(!ready)ready=(async()=>{
  await db.query(`CREATE TABLE IF NOT EXISTS whatsapp_thread_processos(
    thread_id uuid NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
    processo_id uuid NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
    solicitacao_id uuid,solicitacao_hash text,contexto_ia jsonb,criado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(thread_id,processo_id),UNIQUE(thread_id,solicitacao_id));
    CREATE INDEX IF NOT EXISTS idx_whatsapp_thread_processos_processo ON whatsapp_thread_processos(processo_id);
    INSERT INTO whatsapp_thread_processos(thread_id,processo_id)
      SELECT t.id,p.id FROM whatsapp_threads t JOIN processos p ON p.id=t.processo_id AND p.cliente_id=t.cliente_id
      ON CONFLICT(thread_id,processo_id) DO NOTHING;`);
 })().catch(e=>{ready=null;throw e;});
 await ready;
}
export async function registrarVinculoPedido(c:any,threadId:string,processoId:string,solicitacaoId?:string|null){
 const r=await c.query(`INSERT INTO whatsapp_thread_processos(thread_id,processo_id,solicitacao_id)
   SELECT t.id,p.id,$3::uuid FROM whatsapp_threads t JOIN processos p ON p.id=$2 AND p.cliente_id=t.cliente_id
   WHERE t.id=$1 ON CONFLICT(thread_id,processo_id) DO UPDATE SET processo_id=EXCLUDED.processo_id RETURNING processo_id`,[threadId,processoId,solicitacaoId||null]);
 if(!r.rowCount)throw Error('O pedido não corresponde ao cliente da conversa.');
}
export async function listarPedidosConversa(c:any,threadId:string){
 return (await c.query(`SELECT p.id,p.numero,p.fase,p.status,p.equipe_empresa,p.valor_total,p.data_criacao,
   COALESCE((SELECT SUM(pg.valor) FROM pagamentos pg WHERE pg.processo_id=p.id),0) AS valor_pago,
   (p.id=t.processo_id) AS atual,EXISTS(SELECT 1 FROM whatsapp_thread_processos w WHERE w.thread_id=t.id AND w.processo_id=p.id) AS vinculado
   FROM whatsapp_threads t JOIN processos p ON p.cliente_id=t.cliente_id
   WHERE t.id=$1 AND t.ativo=true AND p.ativo=true ORDER BY p.numero DESC`,[threadId])).rows;
}
// The caller locks the involved orders before this thread. The advisory lock
// also cancels no in-flight AI send halfway through changing its selected order.
export async function selecionarPedidoConversa(c:any,threadId:string,processoId:string,usuarioId:string,esperado:string|null,solicitacaoId?:string){
 const t=(await c.query('SELECT * FROM whatsapp_threads WHERE id=$1 AND ativo=true FOR UPDATE',[threadId])).rows[0];
 if(!t)throw Error('Conversa não encontrada.');
 if((t.processo_id||null)!==esperado)throw Error('O pedido atual mudou em outra tela. Atualize a conversa antes de continuar.');
 const p=(await c.query('SELECT * FROM processos WHERE id=$1 AND cliente_id=$2 AND ativo=true',[processoId,t.cliente_id])).rows[0];
 if(!p)throw Error('O pedido não corresponde ao cliente da conversa.');
 if(t.processo_id===processoId){await registrarVinculoPedido(c,threadId,processoId,solicitacaoId);return;}
 if(t.processo_id){
  await registrarVinculoPedido(c,threadId,t.processo_id);
  await c.query('UPDATE whatsapp_thread_processos SET contexto_ia=$3::jsonb WHERE thread_id=$1 AND processo_id=$2',[threadId,t.processo_id,JSON.stringify({dados:t.dados_coletados||{},resumo:t.resumo_ia||null})]);
 }
 await registrarVinculoPedido(c,threadId,processoId,solicitacaoId);
 const snapshot=(await c.query('SELECT contexto_ia FROM whatsapp_thread_processos WHERE thread_id=$1 AND processo_id=$2',[threadId,processoId])).rows[0]?.contexto_ia;
 await c.query(`UPDATE whatsapp_threads SET processo_id=$2,dados_coletados=$3::jsonb,resumo_ia=$4,
   modo_atendimento='AGUARDANDO',erro_ia=NULL,atualizado_em=clock_timestamp() WHERE id=$1`,[threadId,processoId,JSON.stringify(snapshot?.dados||{}),snapshot?.resumo||null]);
 const estado=(await c.query("SELECT to_regclass('whatsapp_fluxo_estados_experimentais') AS existe")).rows[0]?.existe;
 if(estado)await c.query(`UPDATE whatsapp_fluxo_estados_experimentais SET bloco_atual=NULL,aguardando_cliente=false,
   reiniciado_em=clock_timestamp(),versao_publicada_em=NULL,atualizado_em=clock_timestamp() WHERE thread_id=$1`,[threadId]);
 const nome=p.fase==='ORCAMENTO'?etiquetaStatusOrcamento(p.status):etapaPorStatus(p.status)?.etiqueta;
 const cor=p.fase==='ORCAMENTO'?(nome==='AGUARDANDO PAGAMENTO'?'#F59E0B':'#2563EB'):etapaPorStatus(p.status)?.cor;
 const fases=[...ETAPAS_PEDIDO.map(e=>e.etiqueta),'GERAR ORÇAMENTO','EM NEGOCIAÇÃO','AGUARDANDO PAGAMENTO','REPOSIÇÃO'];
 await c.query(`DELETE FROM whatsapp_thread_etiquetas w USING whatsapp_etiquetas e
   WHERE w.etiqueta_id=e.id AND w.thread_id=$1 AND e.nome=ANY($2::text[])`,[threadId,fases]);
 for(const tag of [...(nome?[{nome,cor}]:[]),...(p.reposicao?[{nome:'REPOSIÇÃO',cor:'#0EA5E9'}]:[])]){
  const e=(await c.query('INSERT INTO whatsapp_etiquetas(nome,cor,ativo) VALUES($1,$2,true) ON CONFLICT(nome) DO UPDATE SET ativo=true,cor=EXCLUDED.cor RETURNING id',[tag.nome,tag.cor])).rows[0];
  await c.query('INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[threadId,e.id]);
 }
 await c.query('UPDATE whatsapp_threads SET etapa_etiqueta_manual=true WHERE id=$1',[threadId]);
 await c.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos)
   VALUES($1,'PEDIDO_ATUAL_WHATSAPP','Pedido selecionado no atendimento do WhatsApp',$2,$3)`,[processoId,usuarioId,{thread_id:threadId,processo_anterior_id:t.processo_id||null}]);
}
