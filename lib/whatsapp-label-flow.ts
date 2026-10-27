import { db } from "@/lib/db";

export const ETAPAS=[
  "GERAR ORÇAMENTO",
  "EM NEGOCIAÇÃO",
  "CRIAR LAYOUT",
  "LAYOUT EM DESENVOLVIMENTO",
  "EM PRODUÇÃO",
  "NA LOJA PARA RETIRADA",
  "MATERIAL ENTREGUE",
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
  // Renomeia preservando o ID e os vínculos das conversas existentes.
  await db.query(`
    DO $rename$
    BEGIN
      LOCK TABLE whatsapp_etiquetas IN SHARE ROW EXCLUSIVE MODE;
      UPDATE whatsapp_etiquetas SET nome='MATERIAL ENTREGUE'
      WHERE nome='PEDIDO CONCLUIDO'
        AND NOT EXISTS(SELECT 1 FROM whatsapp_etiquetas WHERE nome='MATERIAL ENTREGUE');
      -- Se ambos já existem, conserva os registros e reúne os vínculos.
      INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
      SELECT wte.thread_id,nova.id
      FROM whatsapp_thread_etiquetas wte
      JOIN whatsapp_etiquetas antiga ON antiga.id=wte.etiqueta_id AND antiga.nome='PEDIDO CONCLUIDO'
      JOIN whatsapp_etiquetas nova ON nova.nome='MATERIAL ENTREGUE'
      ON CONFLICT DO NOTHING;
      UPDATE whatsapp_etiquetas SET ativo=false WHERE nome='PEDIDO CONCLUIDO';
    END; $rename$;
  `);
  await db.query(`
    INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
    VALUES
      ('GERAR ORÇAMENTO','#F59E0B',true),
      ('GERAR LISTA DE PROD.','#0EA5E9',true),
      ('EM NEGOCIAÇÃO','#2563EB',true),
      ('EM PRODUÇÃO','#16A34A',true),
      ('LAYOUT EM DESENVOLVIMENTO','#8B5CF6',true),
      ('MATERIAL ENTREGUE','#059669',true),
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

export function permitirEtiquetaAutomatica(args:{manual:boolean;atuais:string[];nome:string;pdf:boolean;status?:string;reconciliacao?:boolean;pdfConfirmado?:boolean}){
  const iniciais=["GERAR ORÇAMENTO","Orçamento","Novo contato","Aguardando cliente"];
  const iniciaisOuNegociacao=[...iniciais,"EM NEGOCIAÇÃO"];
  if(args.nome==="EM NEGOCIAÇÃO"&&args.atuais.some(n=>!iniciaisOuNegociacao.includes(n)))return false;
  if(args.manual&&!(args.pdfConfirmado&&args.nome==="EM NEGOCIAÇÃO"&&args.atuais.every(n=>iniciaisOuNegociacao.includes(n))))return false;
  if(iniciais.includes(args.nome)&&(args.pdf||["EM_NEGOCIACAO","PROPOSTA_ENVIADA"].includes(args.status||"")||args.atuais.some(n=>!iniciais.includes(n))))return false;
  if(args.reconciliacao&&args.atuais.length){
    return args.nome==="EM NEGOCIAÇÃO"&&args.pdf&&args.atuais.every(n=>iniciaisOuNegociacao.includes(n));
  }
  return true;
}

export async function definirEtiquetaEtapaWhatsapp(threadId:string,nomeEtiqueta:string,opts:{reconciliacao?:boolean;pdfConfirmado?:boolean}={}){
  await garantirEtiquetasComerciaisWhatsapp();
  if(nomeEtiqueta==="PEDIDO CONCLUIDO")nomeEtiqueta="MATERIAL ENTREGUE";
  if(!ETAPAS.includes(nomeEtiqueta))return;
  // Etapas reservadas à escolha manual no atendimento.
  if(["LAYOUT EM DESENVOLVIMENTO","EM PRODUÇÃO","AGUARDANDO PAGAMENTO"].includes(nomeEtiqueta))return;

  const etiqueta=await db.query(
    "SELECT id FROM whatsapp_etiquetas WHERE nome=$1 AND ativo=true LIMIT 1",
    [nomeEtiqueta]
  );
  if(!etiqueta.rowCount)return;

  // Remover a etiqueta antiga e aplicar a nova na mesma transação.
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const atual=await client.query(`
      SELECT t.etapa_etiqueta_manual,p.status,
        ARRAY(SELECT e.nome FROM whatsapp_thread_etiquetas w JOIN whatsapp_etiquetas e ON e.id=w.etiqueta_id
          WHERE w.thread_id=t.id AND e.nome=ANY($2::text[])) AS etapas,
        EXISTS(SELECT 1 FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id
          AND m.direcao='SAIDA' AND m.tipo='DOCUMENT' AND m.excluido_em IS NULL
          AND m.meta_message_id IS NOT NULL AND m.status IN ('ENVIADA','ENTREGUE','LIDA')
          AND (m.raw_json->>'processo_id'=p.id::text OR m.nome_arquivo LIKE '#'||p.numero::text||' - %.pdf')) AS pdf
      FROM whatsapp_threads t LEFT JOIN processos p ON p.id=t.processo_id
      WHERE t.id=$1 FOR UPDATE OF t
    `,[threadId,ETAPAS]);
    const a=atual.rows[0];
    if(!a||!permitirEtiquetaAutomatica({manual:Boolean(a.etapa_etiqueta_manual),atuais:a.etapas||[],nome:nomeEtiqueta,pdf:Boolean(a.pdf),status:a.status,...opts})){
      await client.query("COMMIT");return;
    }
    if(opts.pdfConfirmado)await client.query("UPDATE whatsapp_threads SET etapa_etiqueta_manual=false WHERE id=$1",[threadId]);
    await client.query(`
      DELETE FROM whatsapp_thread_etiquetas wte
      USING whatsapp_etiquetas e
      WHERE wte.etiqueta_id=e.id
        AND wte.thread_id=$1
        AND e.nome = ANY($2::text[])
    `,[threadId,ETAPAS]);
    await client.query(`
      INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
      VALUES($1,$2)
      ON CONFLICT DO NOTHING
    `,[threadId,etiqueta.rows[0].id]);
    await client.query("COMMIT");
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }finally{
    client.release();
  }
}

export async function marcarEtiquetaHumanizadaWhatsapp(threadId:string){
  const r=await db.query(`
    INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
    VALUES ('ATENDIMENTO HUMANIZADO','#64748B',true)
    ON CONFLICT (nome) DO UPDATE SET ativo=true
    RETURNING id
  `);
  await db.query(`
    INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
    VALUES($1,$2) ON CONFLICT DO NOTHING
  `,[threadId,r.rows[0].id]);
}

