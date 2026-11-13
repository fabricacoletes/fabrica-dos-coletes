type OpcoesEntrega={autorizar_entrega_saldo?:boolean;motivo_entrega_saldo?:string;data_cobranca?:string};
export async function conferirEntregaComSaldo(client:any,p:any,usuarioId:string,options:OpcoesEntrega={}){
 const recebido=Number((await client.query("SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos WHERE processo_id=$1",[p.id])).rows[0].total);
 const total=Number(p.valor_total),pago=Number(p.valor_pago||0);
 if(!Number.isFinite(total)||total<=0||!Number.isFinite(recebido)||recebido<0||recebido>total+0.005||Math.abs(recebido-pago)>0.005)throw Error("Confira os valores e o histórico de pagamentos antes de marcar material entregue.");
 const saldo=Math.max(0,total-recebido);
 if(saldo<=0.005)return false;
 if(options.autorizar_entrega_saldo!==true)throw Error("Autorize a entrega com saldo em aberto para continuar.");
 const motivo=String(options.motivo_entrega_saldo||"").trim();
 if(motivo.length>1000)throw Error("O motivo deve ter até 1000 caracteres.");
 const data=String(options.data_cobranca||"").trim()||null;
 if(data&&(!/^\d{4}-\d{2}-\d{2}$/.test(data)||!Number.isFinite(new Date(data+"T12:00:00Z").getTime())||new Date(data+"T12:00:00Z").toISOString().slice(0,10)!==data))throw Error("Data combinada para pagamento inválida.");
 await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'ENTREGA_COM_SALDO','Entrega com saldo em aberto autorizada manualmente',$2,$3)`,[p.id,usuarioId,{valor_total:total,valor_pago:recebido,saldo_em_aberto:saldo,motivo:motivo||null,data_cobranca:data,autorizado_por:usuarioId}]);
 return true;
}
