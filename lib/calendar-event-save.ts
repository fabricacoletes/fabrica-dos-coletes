import {corrigirProducaoIndevida} from "@/lib/correct-order-layout";
import {db} from '@/lib/db';
import {ensureProcessLifecycleSchema} from '@/lib/ensure-process-lifecycle-schema';
import {alterarEtapaPedido} from '@/lib/order-stage-sync';
import {normalizarStatusPedido,pedidoEmConcluidos,etapaPorStatus} from '@/lib/order-stage-names';

const tipos=new Set(['ENTREGA','PAGAR','RECEBER','COMPRA_MATERIAL','ARTE','MANUAL','FOLLOW_UP','CONTATO','LEMBRETE','OUTRO']);
const origensEntrega=['DIGITACAO_PEDIDO','ENTREGA_LAYOUT_ETIQUETA','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function conflito(message:string){return Object.assign(new Error(message),{status:409});}

export async function salvarCompromisso(body:any,usuarioId:string,id?:string){
  const titulo=String(body?.titulo||'').trim();
  if(!titulo||!body?.data_inicio||!Number.isFinite(new Date(body.data_inicio).getTime()))throw Error('Título e início válidos são obrigatórios.');
  if(body.data_fim&&(!Number.isFinite(new Date(body.data_fim).getTime())||new Date(body.data_fim)<new Date(body.data_inicio)))throw Error('O fim não pode ser anterior ao início.');
  const tipo=String(body.tipo||'MANUAL');
  if(!tipos.has(tipo))throw Error('Tipo de compromisso inválido.');
  for(const value of [id,body.processo_id,body.cliente_id].filter(Boolean))if(!uuid.test(String(value)))throw Error('Cliente, pedido ou compromisso inválido.');
  if(body.status&&!etapaPorStatus(body.status))throw Error('Status de pedido inválido.');
  await ensureProcessLifecycleSchema();
  const c=await db.connect();
  try{
    await c.query('BEGIN');
    // A ordem de travas é a mesma de Vendas: pedido antes do evento/WhatsApp.
    const vinculo=id?(await c.query('SELECT processo_id FROM eventos_calendario WHERE id=$1 AND ativo=true',[id])).rows[0]:null;
    if(id&&!vinculo)throw conflito('Este compromisso não está mais no calendário. Atualize a página.');
    const ids=[...new Set([vinculo?.processo_id,body.processo_id].filter(Boolean))].sort();
    const pedidos=ids.length?(await c.query('SELECT * FROM processos WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ids])).rows:[];
    const anterior=id?(await c.query('SELECT * FROM eventos_calendario WHERE id=$1 AND ativo=true FOR UPDATE',[id])).rows[0]:null;
    if(id&&(!anterior||anterior.processo_id!==vinculo.processo_id))throw conflito('O compromisso mudou em outra sessão. Reabra antes de salvar.');
    if(anterior&&origensEntrega.includes(anterior.origem)&&anterior.processo_id!==(body.processo_id||null))throw Error('Este evento acompanha um pedido. Para outro pedido, crie um novo compromisso.');
    const pedido=pedidos.find((p:any)=>p.id===body.processo_id);
    if(body.processo_id&&(!pedido||pedido.ativo!==true))throw Error('Pedido não encontrado ou inativo.');
    if(body.cliente_id&&!(await c.query('SELECT id FROM clientes WHERE id=$1 AND ativo=true',[body.cliente_id])).rowCount)throw Error('Cliente não encontrado ou inativo.');
    if(pedido&&body.cliente_id&&pedido.cliente_id!==body.cliente_id)throw Error('O cliente deve corresponder ao pedido selecionado.');
    const statusAtual=pedido?normalizarStatusPedido(pedido.status):'';
    const status=String(body.status||'');
    if(status&&(!pedido||pedido.fase!=='VENDA'))throw Error('Selecione um pedido de venda para alterar o status.');
    if(status&&normalizarStatusPedido(body.status_anterior)!==statusAtual)throw conflito('O status do pedido mudou em outra tela. Reabra o compromisso para conferir.');
    const mudouStatus=Boolean(status&&status!==statusAtual);
    const clienteId=body.cliente_id||pedido?.cliente_id||null;
    const descricao=String(body.descricao||'').trim()||null;
    let eventoId=id||'';
    if(id){
      await c.query(`UPDATE eventos_calendario SET titulo=$1,tipo=$2,data_inicio=$3,data_fim=$4,descricao=$5,
        cliente_id=$6,processo_id=$7,atualizado_em=now() WHERE id=$8`,
        [titulo,tipo,body.data_inicio,body.data_fim||null,descricao,clienteId,body.processo_id||null,id]);
    }else{
      eventoId=(await c.query(`INSERT INTO eventos_calendario(titulo,tipo,data_inicio,data_fim,descricao,cliente_id,processo_id,origem,concluido,ativo)
        VALUES($1,$2,$3,$4,$5,$6,$7,'MANUAL',false,true) RETURNING id`,
        [titulo,tipo,body.data_inicio,body.data_fim||null,descricao,clienteId,body.processo_id||null])).rows[0].id;
    }
    let avisoMaterial=false;
    if(mudouStatus){
      // A rotina compartilhada substitui o evento pela etapa correta e pelo prazo do pedido.
      if(!(statusAtual==='DIGITACAO'&&status==='PRENSA')){
        await c.query('UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE id=$1',[eventoId]);
      }
      const correcaoProducao=body.corrigir_producao===true&&statusAtual==='PRENSA'&&['DIGITACAO','LAYOUT_APROVACAO'].includes(status);
      const resultado=correcaoProducao?{...await corrigirProducaoIndevida(c,pedido.id,usuarioId,{
        confirmado:true,numero:pedido.numero,atualizado_em:pedido.atualizado_em,status_destino:status,
        motivo:'Correção de produção indevida para '+(status==='DIGITACAO'?'digitação':'layout em desenvolvimento')+' solicitada no calendário.'
      }),avisoMaterial:false}:await alterarEtapaPedido(c,pedido.id,status,usuarioId,{
        autorizar_entrega_saldo:body?.autorizar_entrega_saldo===true,
      motivo_entrega_saldo:body?.motivo_entrega_saldo,
      data_cobranca:body?.data_cobranca,
      iniciarLayout:true,
        liberacao_financeira_manual:body.liberacao_financeira_manual===true,
        liberacao_financeira_motivo:body.liberacao_financeira_motivo
      });
      avisoMaterial=resultado.avisoMaterial;
      if(!pedidoEmConcluidos(status)){
        // Preserva edições explícitas sem copiar a descrição antiga de layout para produção.
        const novo=(await c.query(`SELECT id FROM eventos_calendario WHERE processo_id=$1 AND ativo=true
          AND origem=ANY($2::text[]) ORDER BY criado_em DESC LIMIT 1`,[pedido.id,status==='DIGITACAO'?['DIGITACAO_PEDIDO']:status==='LAYOUT_APROVACAO'?['ENTREGA_LAYOUT_ETIQUETA']:['ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA']])).rows[0];
        if(novo){
          if(correcaoProducao&&status==='LAYOUT_APROVACAO')await c.query('UPDATE eventos_calendario SET data_inicio=$1,data_fim=$2 WHERE id=$3',[body.data_inicio,body.data_fim||null,novo.id]);
          await c.query(`UPDATE eventos_calendario SET titulo=CASE WHEN $2 THEN $3 ELSE titulo END,
            descricao=CASE WHEN $4 THEN $5 ELSE descricao END WHERE id=$1`,
            [novo.id,!anterior||titulo!==anterior.titulo,titulo,!anterior||descricao!==(anterior.descricao||null),descricao]);
          eventoId=novo.id;
        }
      }
    }else if(pedido&&pedidoEmConcluidos(statusAtual)){
      await c.query('UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE id=$1',[eventoId]);
    }else if(anterior&&['DIGITACAO_PEDIDO','ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA'].includes(anterior.origem)&&new Date(anterior.data_inicio).getTime()!==new Date(body.data_inicio).getTime()){
      await c.query(`UPDATE processos SET data_prevista_entrega=($1::timestamptz AT TIME ZONE 'America/Bahia')::date,atualizado_em=now() WHERE id=$2`,[body.data_inicio,pedido.id]);
      if(anterior.origem!=='DIGITACAO_PEDIDO')await c.query("UPDATE eventos_calendario SET origem='ENTREGA_AJUSTADA' WHERE id=$1",[eventoId]);
    }
    await c.query('COMMIT');
    return {ok:true,id:eventoId,processo_id:body.processo_id||null,status:status||statusAtual||null,avisoMaterial};
  }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}
  finally{c.release();}
}


