import {reiniciarPrazoEtapa} from "@/lib/order-stage-deadline";
import {normalizarStatusPedido} from '@/lib/order-stage-names';
import {sincronizarEtapaPedido} from '@/lib/order-stage-sync';

/** Correção explícita de produção lançada por engano; o histórico anterior permanece. */
export async function corrigirProducaoIndevida(client:any,id:string,usuarioId:string,body:any){
 const destino=body?.status_destino??'LAYOUT_APROVACAO';
 if(!['LAYOUT_APROVACAO','DIGITACAO'].includes(destino))throw Error('Etapa de correção inválida.');
 const motivo=String(body?.motivo||'').trim();
 const versao=new Date(body?.atualizado_em||'').getTime();
 const numero=Number(body?.numero);
 const numeroValido=/^[0-9]+$/.test(String(body?.numero??''))&&Number.isSafeInteger(numero)&&numero>0;
 if(body?.confirmado!==true||motivo.length<10||motivo.length>1000||!Number.isFinite(versao)||!numeroValido)throw Error('Confirme a correção e informe o motivo.');
 const p=(await client.query("SELECT * FROM processos WHERE id=$1 AND fase='VENDA' AND ativo=true FOR UPDATE",[id])).rows[0];
 if(!p)throw Error('Venda não encontrada.');
 if(Number(p.numero)!==numero||new Date(p.atualizado_em).getTime()!==versao)throw Error('O pedido mudou em outra tela. Atualize antes de corrigir.');
 if(normalizarStatusPedido(p.status)!=='PRENSA')throw Error('Esta correção está disponível apenas para pedidos em produção lançados indevidamente.');
 const anterior=(await client.query(`SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem='ENTREGA_LAYOUT_ETIQUETA' ORDER BY criado_em DESC,id DESC LIMIT 1`,[id])).rows[0];
 await client.query(`UPDATE processos SET status=$2,data_inicio_producao=NULL,data_prevista_entrega=NULL,data_aprovacao_layout=NULL,layout_aprovado_por=NULL,atualizado_em=now() WHERE id=$1`,[id,destino]);
 await client.query(`UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA','ENTREGA_LAYOUT_ETIQUETA','DIGITACAO_PEDIDO') AND ativo=true`,[id]);
 if(anterior&&destino==='LAYOUT_APROVACAO')await client.query(`UPDATE eventos_calendario SET ativo=true,concluido=false,atualizado_em=now() WHERE id=$1 AND processo_id=$2`,[anterior.id,id]);
 await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos) VALUES($1,'CORRECAO_ETAPA',$2,$3,$4,$5)`,[id,'Produção lançada indevidamente. Pedido devolvido para '+(destino==='DIGITACAO'?'digitação.':'layout em desenvolvimento.'),usuarioId,
  {status:p.status,data_inicio_producao:p.data_inicio_producao,data_prevista_entrega:p.data_prevista_entrega,data_aprovacao_layout:p.data_aprovacao_layout,layout_aprovado_por:p.layout_aprovado_por},
  {status:destino,data_inicio_producao:null,data_prevista_entrega:null,data_aprovacao_layout:null,layout_aprovado_por:null,motivo,evento_layout_restaurado:destino==='LAYOUT_APROVACAO'?(anterior?.id||null):null}]);
 if(destino==="DIGITACAO")await reiniciarPrazoEtapa(client,id,destino,usuarioId);
 await sincronizarEtapaPedido(client,id,{iniciarEtapa:true});
 return {ok:true,status:destino,numero:p.numero};
}

