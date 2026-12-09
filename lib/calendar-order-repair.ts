import {consolidarEventoReposicao} from "@/lib/replacement-payment-calendar";
import {sincronizarEventoDigitacao} from "@/lib/calendar-typing-event";
import { prazoLayout } from "@/lib/order-stage-sync";
import { horarioEntregaCalendario } from "@/lib/calendar-delivery-date";

// Explicit repair only. Order locks are shared with stage transitions and approval.
// Historical/deleted/completed events count as existing; never resurrect them here.
export async function repararEventosPedidos(client:any,usuarioId:string){
  const pedidos=await client.query(`SELECT p.id,p.numero,p.status,p.cliente_id,p.equipe_empresa,
      p.data_fechamento,p.data_prevista_entrega,p.reposicao,c.nome AS cliente_nome,
      (SELECT h.criado_em FROM processo_historico h WHERE h.processo_id=p.id
        AND h.tipo_evento='STATUS' AND h.dados_novos->>'status'='LAYOUT_APROVACAO'
        ORDER BY h.criado_em DESC LIMIT 1) AS inicio_layout
    FROM processos p LEFT JOIN clientes c ON c.id=p.cliente_id
    WHERE p.ativo=true AND p.fase='VENDA' AND p.status IN ('DIGITACAO','LAYOUT_APROVACAO','PRENSA','COSTURA')
    ORDER BY p.id FOR UPDATE OF p`);
  const criados:number[]=[];
  const consolidados:number[]=[];
  for(const p of pedidos.rows){
    if(p.reposicao){
      // Uma entrega de reposição existente já representa o pedido, mesmo durante o layout.
      // A sincronização explícita não recria eventos removidos nem recalcula o prazo.
      const atual=(await client.query(`SELECT id FROM eventos_calendario WHERE processo_id=$1
        AND ativo=true AND concluido=false
        AND origem IN ('DIGITACAO_PEDIDO','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
        ORDER BY CASE origem WHEN 'ENTREGA_AJUSTADA' THEN 0 WHEN 'ENTREGA_AUTOMATICA' THEN 1 ELSE 2 END,
          criado_em DESC,id DESC LIMIT 1`,[p.id])).rows[0];
      if(atual){
        const desativados=await consolidarEventoReposicao(client,p.id,atual.id);
        if(desativados.length){
          consolidados.push(p.numero);
          await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos)
            VALUES($1,'CALENDARIO_CONSOLIDADO','Eventos automáticos extras da reposição desativados; entrega prevista preservada.',$2,$3)`,
            [p.id,usuarioId,{evento_mantido:atual.id,eventos_desativados:desativados}]);
        }
        continue;
      }
    }
    if(p.status==='DIGITACAO'){
      // Recover the missing stage introduced before its calendar integration.
      // Keep deliberately removed typing events removed on later repairs.
      const existente=await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem='DIGITACAO_PEDIDO' LIMIT 1",[p.id]);
      if(!existente.rowCount&&await sincronizarEventoDigitacao(client,p.id)){
        criados.push(p.numero);
        await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos)
          VALUES($1,'CALENDARIO_REPARADO','Evento de digitação ausente recuperado.',$2,$3)`,[p.id,usuarioId,{origem:'DIGITACAO_PEDIDO'}]);
      }
      continue;
    }
    const layout=p.status==='LAYOUT_APROVACAO';
    const origem=layout?'ENTREGA_LAYOUT_ETIQUETA':'ENTREGA_AUTOMATICA';
    const existente=await client.query(`SELECT id FROM eventos_calendario WHERE processo_id=$1
      AND (origem=$2 OR ($2='ENTREGA_AUTOMATICA' AND origem='ENTREGA_AJUSTADA')) LIMIT 1`,[p.id,origem]);
    if(existente.rowCount)continue;
    const base=layout?(p.inicio_layout||p.data_fechamento):p.data_prevista_entrega;
    if(!base)continue; // Do not invent a deadline without a recorded start/date.
    const data=layout?prazoLayout(new Date(base)):horarioEntregaCalendario(base);
    const titulo=(layout?'ENTREGA DE LAYOUT - ':'ENTREGA DE MATERIAL - ')+(String(p.equipe_empresa||'').trim()||p.cliente_nome||'Cliente')+' #'+p.numero;
    await client.query(`INSERT INTO eventos_calendario(titulo,tipo,data_inicio,descricao,cliente_id,processo_id,origem,concluido,ativo)
      VALUES($1,'ENTREGA',$2,$3,$4,$5,$6,false,true)`,[titulo,data,layout?'Prazo de dois dias úteis a partir do início do layout registrado.':'Entrega prevista registrada no pedido.',p.cliente_id,p.id,origem]);
    await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos)
      VALUES($1,'CALENDARIO_REPARADO','Evento ausente do pedido recuperado sem alterar a etapa ou o prazo original.',$2,$3)`,[p.id,usuarioId,{origem,data_inicio:data}]);
    criados.push(p.numero);
  }
  // Only untouched automatic events at UTC midnight: preserve manually edited times.
  const ajustados=await client.query(`UPDATE eventos_calendario e SET
      data_inicio=(p.data_prevista_entrega::date + time '12:00') AT TIME ZONE 'America/Bahia',atualizado_em=now()
    FROM processos p WHERE e.processo_id=p.id AND p.ativo=true AND p.fase='VENDA'
      AND p.status IN ('PRENSA','COSTURA') AND e.ativo=true AND e.concluido=false
      AND e.origem='ENTREGA_AUTOMATICA' AND e.data_fim IS NULL
      AND e.data_inicio=(p.data_prevista_entrega::date::timestamp AT TIME ZONE 'UTC')
      AND (e.data_inicio AT TIME ZONE 'UTC')::time=time '00:00' AND e.atualizado_em=e.criado_em
    RETURNING p.numero`);
  return {criados,consolidados,horarios_ajustados:ajustados.rows.map((r:any)=>r.numero)};
}

