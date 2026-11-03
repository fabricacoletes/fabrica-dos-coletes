// Use the caller's transaction: failed payments must not leave a replacement label.
export async function aplicarEtiquetaReposicaoPedido(client:any,processoId:string){
  const pedido=await client.query("SELECT reposicao FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",[processoId]);
  if(pedido.rows[0]?.reposicao!==true)return;
  const threads=await client.query("SELECT id FROM whatsapp_threads WHERE processo_id=$1 ORDER BY id FOR UPDATE",[processoId]);
  if(!threads.rowCount)return;
  const etiqueta=await client.query(`INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
    VALUES('REPOSIÇÃO','#0EA5E9',true) ON CONFLICT(nome) DO UPDATE SET ativo=true RETURNING id`);
  await client.query(`INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
    SELECT id,$2 FROM whatsapp_threads WHERE id=ANY($1::uuid[]) ON CONFLICT DO NOTHING`,
    [threads.rows.map((t:any)=>t.id),etiqueta.rows[0].id]);
}
