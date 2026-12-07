import {sincronizarAgendaReposicao} from "@/lib/replacement-payment-calendar";
import {horarioEntregaCalendario} from "@/lib/calendar-delivery-date";
// The caller holds the order lock. Prefer the deadline set on stage entry.
export async function sincronizarEventoDigitacao(client:any,processoId:string){
 const reposicao=(await client.query("SELECT reposicao FROM processos WHERE id=$1",[processoId])).rows[0]?.reposicao;
 if(reposicao){await sincronizarAgendaReposicao(client,processoId,{preservarPrevisao:true});return true;}
 const p=(await client.query(`SELECT p.id,p.numero,p.cliente_id,p.equipe_empresa,p.data_fechamento,p.data_prevista_entrega,p.prazo_dias_uteis,c.nome AS cliente_nome
   FROM processos p LEFT JOIN clientes c ON c.id=p.cliente_id
   WHERE p.id=$1 AND p.ativo=true AND p.fase='VENDA' AND p.status='DIGITACAO' FOR UPDATE OF p`,[processoId])).rows[0];
 if(!p)return false;
 const existente=(await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem='DIGITACAO_PEDIDO' AND ativo=true LIMIT 1",[processoId])).rows[0];
 if(existente)return false;
 const anterior=(await client.query(`SELECT data_inicio,data_fim FROM eventos_calendario WHERE processo_id=$1
   AND origem IN ('ENTREGA_LAYOUT_ETIQUETA','DIGITACAO_PEDIDO') AND concluido=false
   ORDER BY criado_em DESC,id DESC LIMIT 1`,[processoId])).rows[0];
 const entrada=(await client.query(`SELECT criado_em FROM processo_historico WHERE processo_id=$1
   AND dados_novos->>'status'='DIGITACAO' ORDER BY criado_em DESC LIMIT 1`,[processoId])).rows[0];
 const data=p.data_prevista_entrega?horarioEntregaCalendario(p.data_prevista_entrega):anterior?.data_inicio||entrada?.criado_em||p.data_fechamento;
 if(!data)throw Error('Pedido em digitação sem data registrada para o calendário.');
 const titulo='DIGITAÇÃO - '+(String(p.equipe_empresa||'').trim()||p.cliente_nome||'Cliente')+' #'+p.numero;
 await client.query(`INSERT INTO eventos_calendario(titulo,tipo,data_inicio,data_fim,descricao,cliente_id,processo_id,origem,concluido,ativo)
   VALUES($1,'ENTREGA',$2,$3,$4,$5,$6,'DIGITACAO_PEDIDO',false,true)`,[titulo,data,p.data_prevista_entrega?null:anterior?.data_fim||null,p.data_prevista_entrega?`Prazo de ${p.prazo_dias_uteis||10} dias úteis a partir da mudança para digitação.`:'Pedido em digitação.',p.cliente_id,p.id]);
 return true;
}
