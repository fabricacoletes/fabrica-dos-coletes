import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
import {ensureWhatsappOwnershipSchema,assumirParaEnvio} from "@/lib/whatsapp-ownership";
import { nomeArquivoOrcamento } from "@/lib/orcamento-filename";
import { db } from "@/lib/db";
import { createHash } from "node:crypto";
import { getSession } from "@/lib/auth";
import { enviarDocumentoWhatsapp } from "@/lib/meta-whatsapp";
import { definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";
import { GET as gerarPdfOrcamento } from "@/app/api/orcamentos/[id]/pdf/route";

export async function POST(
  request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureWhatsappInboxSchema();await ensureWhatsappOwnershipSchema();
  const {id}=await context.params;

  const processo=await db.query(`
    SELECT p.id,p.numero,p.cliente_id,p.fase,p.equipe_empresa,c.equipe_empresa AS cliente_equipe_empresa,
           c.nome AS cliente_nome,c.whatsapp AS cliente_whatsapp
    FROM processos p
    LEFT JOIN clientes c ON c.id=p.cliente_id
    WHERE p.id=$1 AND p.ativo=true AND p.fase='ORCAMENTO'
    LIMIT 1
  `,[id]);

  const o=processo.rows[0];
  if(!o)return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});

  const conversa=await db.query(`
    SELECT t.id,t.wa_id,t.phone_number_id
    FROM whatsapp_threads t
    WHERE t.ativo=true
      AND (
        t.processo_id=$1
        OR (
          t.processo_id IS NULL
          AND t.cliente_id=$2
          AND LENGTH(regexp_replace(COALESCE($3,''),'\\D','','g'))>=11
          AND LENGTH(regexp_replace(COALESCE(t.wa_id,''),'\\D','','g'))>=11
          AND RIGHT(regexp_replace(COALESCE(t.wa_id,''),'\\D','','g'),11)=
              RIGHT(regexp_replace(COALESCE($3,''),'\\D','','g'),11)
        )
      )
    ORDER BY
      CASE WHEN t.processo_id=$1 THEN 0 ELSE 1 END,
      t.ultima_mensagem_em DESC NULLS LAST,
      t.atualizado_em DESC
    LIMIT 1
  `,[id,o.cliente_id,o.cliente_whatsapp||""]);

  const thread=conversa.rows[0];
  if(!thread){
    return Response.json({
      ok:false,
      erro:"Não encontrei uma conversa de WhatsApp vinculada a este cliente."
    },{status:409});
  }

  // Lock consultivo por conversa + orçamento durante a checagem e o envio.
  // Uma segunda requisição recebe conflito, sem enviar o PDF em duplicidade.
  const lockClient=await db.connect();
  let lockAdquirido=false;
  try{
    const lock=await lockClient.query(
      "SELECT pg_try_advisory_lock(hashtext($1::text),hashtext($2::text)) AS obtido",
      [thread.id,id]
    );
    lockAdquirido=lock.rows[0]?.obtido===true;
    if(!lockAdquirido)return Response.json({ok:false,erro:"Envio deste orçamento já em andamento. Confira a conversa antes de tentar novamente."},{status:409});
    await assumirParaEnvio(thread.id,session.userId);
    // O PDF deve refletir quem assumiu a conversa, mesmo antes de vincular o processo.
    await db.query(`
      UPDATE processos SET vendedor_id=$2,atualizado_em=now()
      WHERE id=$1 AND ativo=true AND fase='ORCAMENTO'
        AND vendedor_id IS DISTINCT FROM $2::uuid
    `,[id,session.userId]);
    // Gerar PDF somente após assumir e sincronizar o vendedor do processo.
      const pdfResponse=await gerarPdfOrcamento(request,{params:Promise.resolve({id})});
      if(!pdfResponse.ok){
        const erro=await pdfResponse.json().catch(()=>({}));
        return Response.json({
          ok:false,
          erro:erro?.erro||"Não foi possível gerar o PDF do orçamento."
        },{status:400});
      }
    
      const bytes=Buffer.from(await pdfResponse.arrayBuffer());
      const pdfHash=createHash("sha256").update(bytes).digest("hex");
      const filename=nomeArquivoOrcamento(o);
      const caption=filename.replace(/\.pdf$/i,"");
    
    
    // Repetição só é segura se o conteúdo do PDF for idêntico.
    // PDF atualizado com mesmo nome deve poder seguir o fluxo de envio.
    const anterior=await db.query(`
      SELECT meta_message_id FROM whatsapp_thread_mensagens
      WHERE thread_id=$1 AND direcao='SAIDA' AND tipo='DOCUMENT'
        AND nome_arquivo=$2 AND raw_json->>'pdf_sha256'=$3
        AND excluido_em IS NULL
      ORDER BY id DESC LIMIT 1
    `,[thread.id,filename,pdfHash]);
    if(anterior.rowCount){
      return Response.json({ok:true,repetido:true,conversa_id:thread.id,
        meta_message_id:anterior.rows[0].meta_message_id,numero:o.numero});
    }
    const enviado=await enviarDocumentoWhatsapp({
      waId:thread.wa_id,
      bytes,
      filename,
      mimeType:"application/pdf",
      caption,
      phoneNumberIdOverride:thread.phone_number_id
    });
    const metaId=enviado?.messages?.[0]?.id??null;
    if(!metaId)throw new Error('WhatsApp não confirmou o envio do orçamento. Status preservado.');

    const mensagem=await db.query(`
      INSERT INTO whatsapp_thread_mensagens
        (thread_id,meta_message_id,direcao,tipo,texto,mime_type,nome_arquivo,status,enviado_por,enviado_por_nome,raw_json)
      VALUES
        ($1,$2,'SAIDA','DOCUMENT',$3,'application/pdf',$4,'ENVIADA',$5,$6,$7)
      RETURNING id
    `,[
      thread.id,
      metaId,
      caption,
      filename,
      session.userId,
      session.nome,
      {...enviado,pdf_sha256:pdfHash}
    ]);

    await db.query(`
      UPDATE whatsapp_threads
         SET processo_id=$1,
             ultima_mensagem=$2,
             ultima_mensagem_em=now(),
             atualizado_em=now()
       WHERE id=$3
    `,[id,"[ORÇAMENTO #"+o.numero+" ENVIADO]",thread.id]);

    // Uma conversa vinculada ao orçamento pode ter sido assumida antes da associação.
    // Sincronizar o vendedor ao vincular, sem sobrescrever quando não há responsável.
    await db.query(`
      UPDATE processos p SET vendedor_id=t.responsavel_id,atualizado_em=now()
      FROM whatsapp_threads t
      WHERE p.id=$1 AND t.id=$2 AND t.responsavel_id IS NOT NULL
        AND p.ativo=true AND p.fase='ORCAMENTO'
        AND EXISTS (SELECT 1 FROM vendedores v WHERE v.id=t.responsavel_id AND v.ativo=true)
        AND p.vendedor_id IS DISTINCT FROM t.responsavel_id
    `,[id,thread.id]);

    await db.query(`
      UPDATE processos
         SET status='EM_NEGOCIACAO',
             atualizado_em=now()
       WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true AND status IN ('EM_ABERTO','PROPOSTA_ENVIADA')
    `,[id]);

    await db.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
      VALUES
        ($1,'ORCAMENTO_ENVIADO','Orçamento compartilhado pelo WhatsApp',$2,$3)
    `,[
      id,
      session.userId,
      {
        thread_id:thread.id,
        mensagem_id:mensagem.rows[0]?.id??null,
        meta_message_id:metaId,
        arquivo:filename
      }
    ]).catch(()=>{});

    await definirEtiquetaEtapaWhatsapp(thread.id,"EM NEGOCIAÇÃO").catch((erro)=>console.warn("[orcamento-etiqueta-negociacao-manual]",String(erro)));

    return Response.json({
      ok:true,
      conversa_id:thread.id,
      meta_message_id:metaId,
      numero:o.numero
    });
  }catch(error:any){
    return Response.json({
      ok:false,
      erro:error?.message??"Não foi possível compartilhar o orçamento no WhatsApp."
    },{status:error?.status||400});
  }finally{
    if(lockAdquirido)await lockClient.query(
      "SELECT pg_advisory_unlock(hashtext($1::text),hashtext($2::text))",
      [thread.id,id]
    ).catch(()=>{});
    lockClient.release();
  }
}
