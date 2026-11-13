import {sincronizarAgendaReposicao} from "@/lib/replacement-payment-calendar";
import {reiniciarPrazoEtapa} from "@/lib/order-stage-deadline";
import {sincronizarEventoDigitacao} from "@/lib/calendar-typing-event";
import { ETAPAS_PEDIDO, etapaPorStatus, normalizarStatusPedido } from "@/lib/order-stage-names";
import { entrouEmProducao, validarAvancoStatus } from "@/lib/processo";
import { aprovarLayoutEIniciarProducao } from "@/lib/production-start";
import { calcularDataPrevistaEntrega } from "@/lib/prazo";
import { horarioEntregaCalendario } from "@/lib/calendar-delivery-date";

export function prazoLayout(agora=new Date()){
  const dia=calcularDataPrevistaEntrega(new Date(agora.getTime()+24*60*60*1000),2);
  if(!dia)throw new Error("Não foi possível calcular o prazo do layout.");
  const hora=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Bahia",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(agora);
  return new Date(dia+"T"+hora+"-03:00").toISOString();
}

// Called inside the status transaction, always after locking the order first.
export async function sincronizarEtapaPedido(client:any,processoId:string,options:{iniciarEtapa?:boolean}={}){
  const p=(await client.query(`SELECT p.id,p.numero,p.status,p.cliente_id,p.equipe_empresa,p.data_prevista_entrega,
      c.nome AS cliente_nome FROM processos p LEFT JOIN clientes c ON c.id=p.cliente_id
      WHERE p.id=$1 AND p.fase='VENDA' AND p.ativo=true FOR UPDATE OF p`,[processoId])).rows[0];
  if(!p)throw new Error("Venda não encontrada.");
  const etapa=etapaPorStatus(p.status);
  if(!etapa)throw new Error("Etapa do pedido inválida.");
  const tabelas=(await client.query("SELECT to_regclass('whatsapp_threads') AS threads,to_regclass('whatsapp_etiquetas') AS etiquetas,to_regclass('whatsapp_thread_etiquetas') AS relacao")).rows[0];
  if(tabelas?.threads&&tabelas?.etiquetas&&tabelas?.relacao){
    const threads=await client.query("SELECT id FROM whatsapp_threads WHERE processo_id=$1 ORDER BY id FOR UPDATE",[processoId]);
    if(threads.rowCount){
      const ids=threads.rows.map((t:any)=>t.id);
      const etiqueta=(await client.query("INSERT INTO whatsapp_etiquetas(nome,cor,ativo) VALUES($1,$2,true) ON CONFLICT(nome) DO UPDATE SET ativo=true,cor=EXCLUDED.cor RETURNING id",[etapa.etiqueta,etapa.cor])).rows[0];
      const fases=[...ETAPAS_PEDIDO.map(e=>e.etiqueta),"Em produção"];
      await client.query(`DELETE FROM whatsapp_thread_etiquetas w USING whatsapp_etiquetas e
        WHERE w.etiqueta_id=e.id AND w.thread_id=ANY($1::uuid[]) AND e.nome=ANY($2::text[])`,[ids,fases]);
      await client.query(`INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
        SELECT id,$2 FROM whatsapp_threads WHERE id=ANY($1::uuid[]) ON CONFLICT DO NOTHING`,[ids,etiqueta.id]);
      await client.query("UPDATE whatsapp_threads SET etapa_etiqueta_manual=true,atualizado_em=now() WHERE id=ANY($1::uuid[])",[ids]);
    }
  }

  const tituloBase=(String(p.equipe_empresa||"").trim()||p.cliente_nome||"Cliente")+" #"+p.numero;
  if(etapa.status!=="DIGITACAO")await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem='DIGITACAO_PEDIDO' AND ativo=true",[processoId]);
  if(etapa.status==="DIGITACAO"){
    await sincronizarEventoDigitacao(client,processoId);
    await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem IN ('ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true",[processoId]);
  }else if(etapa.status==="ENTREGUE"){
    // Includes layout, material, adjusted and manually linked order events.
    await client.query("UPDATE eventos_calendario SET ativo=false,concluido=true,atualizado_em=now() WHERE processo_id=$1 AND ativo=true",[processoId]);
  }else if(etapa.status==="CANCELADA"||etapa.status==="MATERIAL_EM_LOJA"){
    await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem IN ('ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true",[processoId]);
  }else if(etapa.status==="PRENSA"){
    await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem='ENTREGA_LAYOUT_ETIQUETA' AND ativo=true",[processoId]);
    const existente=await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true LIMIT 1",[processoId]);
    if(!existente.rowCount&&p.data_prevista_entrega)await client.query(`INSERT INTO eventos_calendario(titulo,tipo,data_inicio,cliente_id,processo_id,origem,concluido,ativo)
      VALUES($1,'ENTREGA',$2,$3,$4,'ENTREGA_AUTOMATICA',false,true)`,["ENTREGA DE MATERIAL - "+tituloBase,horarioEntregaCalendario(p.data_prevista_entrega),p.cliente_id,processoId]);
  }else if(etapa.status==="LAYOUT_APROVACAO"&&options.iniciarEtapa){
    const existente=await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem='ENTREGA_LAYOUT_ETIQUETA' AND ativo=true LIMIT 1",[processoId]);
    if(!existente.rowCount)await client.query(`INSERT INTO eventos_calendario(titulo,tipo,data_inicio,descricao,cliente_id,processo_id,origem,concluido,ativo)
      VALUES($1,'ENTREGA',$2,$3,$4,$5,'ENTREGA_LAYOUT_ETIQUETA',false,true)`,["ENTREGA DE LAYOUT - "+tituloBase,prazoLayout(),"Prazo de dois dias úteis para entrega do layout.",p.cliente_id,processoId]);
  }
  await sincronizarAgendaReposicao(client,processoId,{preservarPrevisao:true});
}

export async function alterarEtapaPedido(client:any,processoId:string,status:unknown,usuarioId:string,options:{iniciarLayout?:boolean;liberacao_financeira_manual?:boolean;liberacao_financeira_motivo?:string}={}){
  const novoStatus=normalizarStatusPedido(status);
  if(!etapaPorStatus(novoStatus))throw new Error("Status inválido.");
  const p=(await client.query(`SELECT p.*,(to_jsonb(p)->>'valor_entrada_acordado') AS entrada_acordada_lida
    FROM processos p WHERE p.id=$1 AND p.fase='VENDA' AND p.ativo=true FOR UPDATE`,[processoId])).rows[0];
  if(!p)throw new Error("Venda não encontrada.");
  const anterior=normalizarStatusPedido(p.status);
  const iniciou=Boolean(p.data_inicio_producao)||["PRENSA","MATERIAL_EM_LOJA","ENTREGUE"].includes(anterior);
  // Cancelar arquiva o pedido e mantém produção e pagamentos no histórico; não gera estorno.
  if(novoStatus!==anterior&&iniciou&&anterior==="CANCELADA"&&["DIGITACAO","LAYOUT_APROVACAO"].includes(novoStatus))throw new Error("Pedido cancelado com produção iniciada exige procedimento específico de reativação.");
  if(novoStatus==="ENTREGUE"&&anterior!=="ENTREGUE"){
    const recebido=Number((await client.query("SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos WHERE processo_id=$1",[processoId])).rows[0].total);
    if(!Number.isFinite(recebido)||Math.abs(recebido-Number(p.valor_pago||0))>0.005||Number(p.valor_total)<=0||recebido+0.005<Number(p.valor_total))throw new Error("Confira a quitação integral e o histórico de pagamentos antes de marcar material entregue.");
  }
  validarAvancoStatus({statusAtual:anterior,novoStatus,formaPagamento:p.forma_pagamento,valorTotal:Number(p.valor_total||0),valorPago:Number(p.valor_pago||0),reposicao:Boolean(p.reposicao),liberacaoFinanceiraManual:Boolean(options.liberacao_financeira_manual||p.liberacao_financeira_manual),valorEntradaAcordado:p.entrada_acordada_lida==null?null:Number(p.entrada_acordada_lida)});
  const produzir=entrouEmProducao(anterior,novoStatus);
  const entrada=Number(p.entrada_acordada_lida),total=Number(p.valor_total||0);
  const exigida=p.entrada_acordada_lida!=null&&Number.isFinite(entrada)&&entrada>0&&entrada<=total?entrada:total*0.6;
  if(produzir&&p.forma_pagamento==="PIX"&&!p.reposicao&&Number(p.valor_pago||0)+0.005<exigida&&options.liberacao_financeira_manual){
    const motivo=String(options.liberacao_financeira_motivo||"").trim();
    if(!motivo)throw new Error("Informe o motivo da liberação financeira manual.");
    await client.query("UPDATE processos SET liberacao_financeira_manual=true,liberacao_financeira_motivo=$1,liberacao_financeira_por=$2,liberacao_financeira_em=now() WHERE id=$3",[motivo,usuarioId,processoId]);
    await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos)
      VALUES($1,'LIBERACAO_FINANCEIRA',$2,$3,$4)`,[processoId,"Produção liberada manualmente com PIX abaixo da entrada exigida",usuarioId,{valor_total:total,valor_pago:Number(p.valor_pago||0),motivo}]);
  }
  if(produzir)await aprovarLayoutEIniciarProducao(client,processoId,usuarioId);
  else await client.query("UPDATE processos SET status=$1,atualizado_em=now() WHERE id=$2",[novoStatus,processoId]);
  const manterPrevisao=anterior==="DIGITACAO"&&novoStatus==="PRENSA"&&Boolean(p.data_prevista_entrega);
  if(anterior!==novoStatus&&!manterPrevisao)await reiniciarPrazoEtapa(client,processoId,novoStatus,usuarioId);
  if(p.status!==novoStatus)await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
    VALUES($1,'STATUS',$2,$3,$4,$5)`,[processoId,"Status alterado para "+etapaPorStatus(novoStatus)!.etiqueta,usuarioId,{status:p.status},{status:novoStatus}]);
  await sincronizarEtapaPedido(client,processoId,{iniciarEtapa:novoStatus==="LAYOUT_APROVACAO"&&(anterior!==novoStatus||options.iniciarLayout===true)});
  return {status:novoStatus,anterior,avisoMaterial:anterior!=="ENTREGUE"&&anterior!=="MATERIAL_EM_LOJA"&&novoStatus==="MATERIAL_EM_LOJA"};
}




