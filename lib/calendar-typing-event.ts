// The caller holds the order lock. Typing has no production deadline:
// preserve an existing preparation date, or place it at its recorded entry.
export async function sincronizarEventoDigitacao(client:any,processoId:string){
 const p=(await client.query(`SELECT p.id,p.numero,p.cliente_id,p.equipe_empresa,p.data_fechamento,c.nome AS cliente_nome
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
 const data=anterior?.data_inicio||entrada?.criado_em||p.data_fechamento;
 if(!data)throw Error('Pedido em digitação sem data registrada para o calendário.');
 const titulo='DIGITAÇÃO - '+(String(p.equipe_empresa||'').trim()||p.cliente_nome||'Cliente')+' #'+p.numero;
 await client.query(`INSERT INTO eventos_calendario(titulo,tipo,data_inicio,data_fim,descricao,cliente_id,processo_id,origem,concluido,ativo)
   VALUES($1,'ENTREGA',$2,$3,$4,$5,$6,'DIGITACAO_PEDIDO',false,true)`,[titulo,data,anterior?.data_fim||null,'Pedido em digitação.',p.cliente_id,p.id]);
 return true;
}
