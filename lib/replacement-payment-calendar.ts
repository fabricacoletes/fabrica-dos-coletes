import {calcularDataPrevistaEntrega} from "@/lib/prazo";
import {horarioEntregaCalendario} from "@/lib/calendar-delivery-date";

// Mantém um único evento automático da reposição; eventos manuais e histórico permanecem.
export async function consolidarEventoReposicao(client:any,id:string,eventoId:string){
 const result=await client.query(`UPDATE eventos_calendario SET ativo=false,atualizado_em=now()
   WHERE processo_id=$1 AND ativo=true AND concluido=false AND id<>$2
     AND origem IN ('DIGITACAO_PEDIDO','ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
   RETURNING id`,[id,eventoId]);
 return result.rows.map((r:any)=>r.id);
}

// The caller owns the transaction and locks the order before changing payments.
export async function sincronizarAgendaReposicao(client:any,id:string,options:{preservarPrevisao?:boolean}={}){
 const p=(await client.query(`SELECT p.*,c.nome AS cliente_nome,
   (SELECT MIN(pg.criado_em) FROM pagamentos pg WHERE pg.processo_id=p.id AND pg.valor>0) AS primeiro_pagamento
   FROM processos p LEFT JOIN clientes c ON c.id=p.cliente_id WHERE p.id=$1 AND p.fase='VENDA' AND p.ativo=true FOR UPDATE OF p`,[id])).rows[0];
 if(!p?.reposicao||['ENTREGUE','MATERIAL_EM_LOJA','CANCELADA'].includes(p.status))return;
 const ajuste=(await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem=\'ENTREGA_AJUSTADA\' AND ativo=true LIMIT 1",[id])).rows[0];
 if(ajuste&&p.data_prevista_entrega){await consolidarEventoReposicao(client,id,ajuste.id);return;}
 const preservar=options.preservarPrevisao&&Boolean(p.data_prevista_entrega);
 const origens=['DIGITACAO_PEDIDO','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'];
 if(!p.primeiro_pagamento&&!preservar){
   await client.query("UPDATE processos SET data_prevista_entrega=NULL WHERE id=$1",[id]);
   await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem=ANY($2::text[]) AND ativo=true",[id,origens]);return;
 }
 const prazo=Number(p.prazo_dias_uteis);
 if(!Number.isInteger(prazo)||prazo<=0)throw Error("Informe o prazo de entrega em dias úteis no orçamento da reposição.");
 // Payment day is the base; count the agreed business days starting the next day.
 const base=new Date(p.primeiro_pagamento);base.setUTCDate(base.getUTCDate()+1);
 const entrega=preservar?new Date(p.data_prevista_entrega).toISOString().slice(0,10):calcularDataPrevistaEntrega(base,prazo)!;
 await client.query("UPDATE processos SET data_prevista_entrega=$1,atualizado_em=now() WHERE id=$2",[entrega,id]);
 const origem=p.status==='DIGITACAO'?'DIGITACAO_PEDIDO':'ENTREGA_AUTOMATICA';
 await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem=ANY($2::text[]) AND origem<>$3 AND ativo=true",[id,origens,origem]);
 const existente=(await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem=$2 AND ativo=true ORDER BY criado_em DESC LIMIT 1",[id,origem])).rows[0];
 let eventoId=existente?.id;
 const titulo='ENTREGA DE REPOSIÇÃO - '+(String(p.equipe_empresa||'').trim()||p.cliente_nome||'Cliente')+' #'+p.numero;
 const descricao='Entrega em '+prazo+' dias úteis após a data do primeiro pagamento.';
 if(existente)await client.query("UPDATE eventos_calendario SET titulo=$1,data_inicio=$2,data_fim=NULL,descricao=$3,atualizado_em=now() WHERE id=$4",[titulo,horarioEntregaCalendario(entrega),descricao,existente.id]);
 else eventoId=(await client.query(`INSERT INTO eventos_calendario(titulo,tipo,data_inicio,descricao,cliente_id,processo_id,origem,concluido,ativo) VALUES($1,'ENTREGA',$2,$3,$4,$5,$6,false,true) RETURNING id`,[titulo,horarioEntregaCalendario(entrega),descricao,p.cliente_id,id,origem])).rows[0].id;
 await consolidarEventoReposicao(client,id,eventoId);
}
