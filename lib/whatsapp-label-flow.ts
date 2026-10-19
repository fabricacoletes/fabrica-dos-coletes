import { db } from "@/lib/db";

const ETAPAS=[
  "GERAR ORÇAMENTO",
  "EM NEGOCIAÇÃO",
  "CRIAR LAYOUT",
  "LAYOUT EM DESENVOLVIMENTO",
  "EM PRODUÇÃO",
  "NA LOJA PARA RETIRADA",
  "PEDIDO CONCLUIDO",
  "CANCELADO",
  "REPOSIÇÃO",
  "AGUARDANDO PAGAMENTO",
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
      ('PEDIDO CONCLUIDO','#059669',true),
      ('CANCELADO','#DC2626',true),
      ('REPOSIÇÃO','#0EA5E9',true),
      ('AGUARDANDO PAGAMENTO','#F59E0B',true)
    ON CONFLICT (nome) DO UPDATE SET ativo=true,cor=EXCLUDED.cor;

    DELETE FROM whatsapp_thread_etiquetas wte
    USING whatsapp_etiquetas e
    WHERE wte.etiqueta_id=e.id
      AND e.nome = ANY(ARRAY['LAYOUT EM APROVAÇÃO','LAYOUT EM NEGOCIAÇÃO']::text[]);

    DELETE FROM whatsapp_etiquetas
    WHERE nome = ANY(ARRAY['LAYOUT EM APROVAÇÃO','LAYOUT EM NEGOCIAÇÃO']::text[]);
  `);

  // Consolida a etiqueta antiga "Em produção" na etiqueta canônica.
  // Evita que uma conversa fique com a versão legada que não dispara o fluxo.
  const canonica=await db.query(
    "SELECT id FROM whatsapp_etiquetas WHERE nome='EM PRODUÇÃO' LIMIT 1"
  );
  const antiga=await db.query(
    "SELECT id FROM whatsapp_etiquetas WHERE nome='Em produção' LIMIT 1"
  );
  if(canonica.rowCount&&antiga.rowCount&&canonica.rows[0].id!==antiga.rows[0].id){
    await db.query(`
      INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
      SELECT thread_id,$1
      FROM whatsapp_thread_etiquetas
      WHERE etiqueta_id=$2
      ON CONFLICT DO NOTHING
    `,[canonica.rows[0].id,antiga.rows[0].id]);
    await db.query(
      "DELETE FROM whatsapp_thread_etiquetas WHERE etiqueta_id=$1",
      [antiga.rows[0].id]
    );
    await db.query(
      "UPDATE whatsapp_etiquetas SET ativo=false WHERE id=$1",
      [antiga.rows[0].id]
    );
  }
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

/** Marca atendimento humanizado sem remover etiquetas comerciais já existentes. */
export async function marcarAtendimentoHumanizadoWhatsapp(threadId:string){
  const etiqueta=await db.query(`
    INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
    VALUES ('ATENDIMENTO HUMANIZADO','#64748B',true)
    ON CONFLICT (nome) DO UPDATE SET ativo=true
    RETURNING id
  `);
  await db.query(`
    INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
    VALUES ($1,$2)
    ON CONFLICT DO NOTHING
  `,[threadId,etiqueta.rows[0].id]);
}
