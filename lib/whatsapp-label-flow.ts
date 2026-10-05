import { db } from "@/lib/db";

const ETAPAS=[
  "GERAR ORÇAMENTO",
  "EM NEGOCIAÇÃO",
  "EM PRODUÇÃO",
  "LAYOUT EM DESENVOLVIMENTO",
  "LAYOUT EM APROVAÇÃO",
  "Novo contato",
  "Orçamento",
  "Aguardando cliente",
  "Layout / Arte",
  "Pagamento pendente",
  "Em produção",
  "Pós-venda"
];

export async function garantirEtiquetasComerciaisWhatsapp(){
  await db.query(`
    INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
    VALUES
      ('GERAR ORÇAMENTO','#F59E0B',true),
      ('EM NEGOCIAÇÃO','#2563EB',true),
      ('EM PRODUÇÃO','#16A34A',true),
      ('LAYOUT EM DESENVOLVIMENTO','#8B5CF6',true),
      ('LAYOUT EM APROVAÇÃO','#EC4899',true)
    ON CONFLICT (nome) DO UPDATE SET ativo=true
  `);
}

export async function definirEtiquetaEtapaWhatsapp(threadId:string,nomeEtiqueta:string){
  await garantirEtiquetasComerciaisWhatsapp();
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
