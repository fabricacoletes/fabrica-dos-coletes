import {calcularDataPrevistaEntrega} from "@/lib/prazo";
import {horarioEntregaCalendario} from "@/lib/calendar-delivery-date";

// Called only on a real stage change, inside the locked order transaction.
export async function reiniciarPrazoEtapa(client:any,processoId:string,status:string,usuarioId:string,agora=new Date(),statusAnterior?:string){
  if(statusAnterior!=="LAYOUT_APROVACAO"||status!=="DIGITACAO")return;
  const anterior=(await client.query("SELECT data_prevista_entrega,prazo_dias_uteis FROM processos WHERE id=$1 FOR UPDATE",[processoId])).rows[0];
  const informado=Number(anterior?.prazo_dias_uteis);
  const prazo=Number.isInteger(informado)&&informado>=1&&informado<=365?informado:10;
  const base=new Date(agora);base.setUTCDate(base.getUTCDate()+1);
  const entrega=calcularDataPrevistaEntrega(base,prazo);
  if(!entrega)throw Error("Não foi possível calcular o prazo de entrega.");
  const descricao=`Prazo de ${prazo} ${prazo===1?"dia útil":"dias úteis"} após a mudança de layout em desenvolvimento para digitação.`;
  await client.query("UPDATE processos SET prazo_dias_uteis=$3,data_prevista_entrega=$1,atualizado_em=now() WHERE id=$2",[entrega,processoId,prazo]);
  await client.query(`UPDATE eventos_calendario SET data_inicio=$1,data_fim=NULL,descricao=$2,atualizado_em=now()
    WHERE processo_id=$3 AND ativo=true AND origem=ANY($4::text[])`,
    [horarioEntregaCalendario(entrega),descricao,processoId,["DIGITACAO_PEDIDO"]]);
  await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
    VALUES($1,'PRAZO_ETAPA',$2,$3,$4,$5)`,[processoId,descricao,usuarioId,anterior,
    {status,prazo_dias_uteis:prazo,data_prevista_entrega:entrega,inicio_contagem:agora.toISOString()}]);
}
