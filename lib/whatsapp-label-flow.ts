import { db } from "@/lib/db";

const ETAPAS=["Novo contato","Orçamento","Aguardando cliente","Layout / Arte","Pagamento pendente","Em produção","Pós-venda"];

export async function definirEtiquetaEtapaWhatsapp(threadId:string,nomeEtiqueta:string){
  if(!ETAPAS.includes(nomeEtiqueta))return;

  const etiqueta=await db.query(
    "SELECT id FROM whatsapp_etiquetas WHERE nome=$1 AND ativo=true LIMIT 1",
    [nomeEtiqueta]
  );
  if(!etiqueta.rowCount)return;

  await db.query(`
    DELETE FROM whatsapp_thread_etiquetas wte
    USING whatsapp_etiquetas e
    WHERE wte.etiqueta_id=e.id
      AND wte.thread_id=$1
      AND e.nome = ANY($2::text[])
  `,[threadId,ETAPAS]);

  await db.query(`
    INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
    VALUES($1,$2)
    ON CONFLICT DO NOTHING
  `,[threadId,etiqueta.rows[0].id]);
}
