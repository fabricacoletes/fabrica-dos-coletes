export function statusOrcamentoNormalizado(status:unknown){
  return ["AGUARDANDO_PAGAMENTO","AGUARDANDO_CLIENTE"].includes(String(status??"").toUpperCase())?"AGUARDANDO_CLIENTE":"EM_NEGOCIACAO";
}
export function etiquetaStatusOrcamento(status:unknown){
  return statusOrcamentoNormalizado(status)==="AGUARDANDO_CLIENTE"?"AGUARDANDO PAGAMENTO":"EM NEGOCIAÇÃO";
}
export async function sincronizarEtiquetaOrcamento(client:any,processoId:string,status:unknown){
  const nome=etiquetaStatusOrcamento(status);
  const threads=await client.query("SELECT id FROM whatsapp_threads WHERE processo_id=$1 ORDER BY id FOR UPDATE",[processoId]);
  if(!threads.rowCount)return;
  const etiqueta=(await client.query("INSERT INTO whatsapp_etiquetas(nome,cor,ativo) VALUES($1,$2,true) ON CONFLICT(nome) DO UPDATE SET ativo=true RETURNING id",[nome,nome==="EM NEGOCIAÇÃO"?"#2563EB":"#F59E0B"])).rows[0];
  const ids=threads.rows.map((t:any)=>t.id);
  await client.query(`DELETE FROM whatsapp_thread_etiquetas w USING whatsapp_etiquetas e WHERE w.etiqueta_id=e.id AND w.thread_id=ANY($1::uuid[]) AND e.nome=ANY($2::text[])`,[ids,["GERAR ORÇAMENTO","EM NEGOCIAÇÃO","AGUARDANDO PAGAMENTO","Novo contato","Orçamento","Aguardando cliente","Pagamento pendente"]]);
  await client.query("INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id) SELECT id,$2 FROM whatsapp_threads WHERE id=ANY($1::uuid[]) ON CONFLICT DO NOTHING",[ids,etiqueta.id]);
  await client.query("UPDATE whatsapp_threads SET etapa_etiqueta_manual=true,atualizado_em=now() WHERE id=ANY($1::uuid[])",[ids]);
}
export async function sincronizarStatusOrcamentoDaEtiqueta(client:any,processoId:string,antes:string[],depois:string[],usuarioId:string){
  const novas=depois.filter(n=>["EM NEGOCIAÇÃO","AGUARDANDO PAGAMENTO"].includes(n)&&!antes.includes(n));
  if(novas.length>1)throw new Error("Selecione apenas um status do orçamento por vez.");
  if(!novas.length)return;
  const p=(await client.query("SELECT status FROM processos WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true FOR UPDATE",[processoId])).rows[0];
  if(!p)return;
  const status=novas[0]==="AGUARDANDO PAGAMENTO"?"AGUARDANDO_CLIENTE":"EM_NEGOCIACAO";
  await client.query("UPDATE processos SET status=$1,atualizado_em=now() WHERE id=$2",[status,processoId]);
  if(p.status!==status)await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos) VALUES($1,'STATUS','Status sincronizado pela etiqueta do WhatsApp',$2,$3,$4)",[processoId,usuarioId,{status:p.status},{status}]);
  await sincronizarEtiquetaOrcamento(client,processoId,status);
}
