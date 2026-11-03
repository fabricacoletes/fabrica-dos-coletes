import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { nomeArquivoOrcamento } from "@/lib/orcamento-filename";
import { db } from "@/lib/db";
import { renderizarOrcamentoPdf } from "@/lib/orcamento-pdf-renderer";
import { enviarDocumentoWhatsapp, metaWhatsappConfigured } from "@/lib/meta-whatsapp";
import { definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";

export async function enviarPdfOrcamentoConfirmado(args:{processoId:string;threadId:string;waId:string;phoneNumberId?:string|null;dadosConfirmados?:Record<string,any>;chaveExecucao?:string;validarAntesEnvio?:()=>Promise<void>}){
  if(!metaWhatsappConfigured())throw new Error("WhatsApp Meta não configurado.");
  const id=args.processoId;
  const [p,itens,empresa,whatsapp]=await Promise.all([
    db.query(`
      SELECT
        p.numero,p.reposicao,p.data_criacao,p.prazo_dias_uteis,p.observacoes,p.valor_total,p.desconto_total,p.equipe_empresa,
        p.forma_pagamento,p.parcelas_cartao,p.data_prevista_entrega,
        (SELECT MAX(pg.criado_em) FROM pagamentos pg WHERE pg.processo_id=p.id AND pg.valor>0) AS data_pagamento_confirmado,
        c.nome AS cliente_nome,c.equipe_empresa AS cliente_equipe_empresa,c.cpf_cnpj AS cliente_documento,c.telefone AS cliente_telefone,
        c.whatsapp AS cliente_whatsapp,c.email AS cliente_email,c.cep AS cliente_cep,
        c.logradouro AS cliente_logradouro,c.numero AS cliente_numero,c.complemento AS cliente_complemento,
        c.bairro AS cliente_bairro,c.cidade AS cliente_cidade,c.uf AS cliente_uf,
        v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id AND ${vendedorComercialSql('v')}
      WHERE p.id=$1 AND p.fase='ORCAMENTO' AND p.ativo=true
      LIMIT 1
    `,[id]),
    db.query(`
      SELECT
        pi.produto_id,pi.descricao,pi.quantidade,pi.valor_unitario,pi.desconto,pi.subtotal,
        pr.codigo,pr.nome AS produto_nome,pr.tamanho,pr.unidade
      FROM processo_itens pi
      LEFT JOIN produtos pr ON pr.id=pi.produto_id
      WHERE pi.processo_id=$1
      ORDER BY pi.id
    `,[id]),
    db.query("SELECT * FROM empresa_configuracao WHERE id=1").catch(()=>({rows:[] as any[]})),
    db.query(`SELECT dados_coletados,resumo_ia FROM whatsapp_threads WHERE processo_id=$1 AND ($2::uuid IS NULL OR id=$2::uuid) ORDER BY atualizado_em DESC LIMIT 1`,[id,args.chaveExecucao?args.threadId:null]).catch(()=>({rows:[] as any[]}))
  ]);

  const o=p.rows[0];
  if(!o)throw new Error("Orçamento não encontrado.");
  const validarSnapshot=async()=>{
    await args.validarAntesEnvio?.();
    if(!args.chaveExecucao)return;
    const [atual,linhas]=await Promise.all([
      db.query(`SELECT p.valor_total,p.equipe_empresa,c.nome AS cliente_nome FROM processos p
       JOIN whatsapp_threads t ON t.processo_id=p.id AND t.cliente_id=p.cliente_id
       JOIN clientes c ON c.id=p.cliente_id AND c.ativo=true
       WHERE p.id=$1 AND t.id=$2 AND p.fase='ORCAMENTO' AND p.ativo=true`,[id,args.threadId]),
      db.query("SELECT produto_id,descricao,quantidade,valor_unitario,desconto,subtotal FROM processo_itens WHERE processo_id=$1 ORDER BY id",[id])
    ]);
    const a=atual.rows[0];
    const campos=["produto_id","descricao","quantidade","valor_unitario","desconto","subtotal"];
    const assinatura=(rows:any[])=>JSON.stringify(rows.map(i=>campos.map(k=>String(i[k]??""))));
    if(!a||Number(a.valor_total)!==Number(o.valor_total)||String(a.equipe_empresa||"")!==String(o.equipe_empresa||"")||a.cliente_nome!==o.cliente_nome||assinatura(linhas.rows)!==assinatura(itens.rows))
      throw new Error("Orçamento mudou durante a geração do PDF; revisar antes de enviar.");
  };
  if(!itens.rows.length||itens.rows.some((i:any)=>!i.quantidade||Number(i.quantidade)<=0||!i.valor_unitario||Number(i.valor_unitario)<=0))
    throw new Error("Orçamento sem itens válidos e precificados.");
  // A conversa pode estar ligada a um orçamento anterior: nunca enviar PDF
  // de itens antigos se eles não correspondem aos dados recém-confirmados.
  const declarados=Array.isArray(args.dadosConfirmados?.itens_orcamento)
    ?args.dadosConfirmados.itens_orcamento:[];
  if(!declarados.length||declarados.length!==itens.rows.length)
    throw new Error("Itens confirmados não correspondem ao orçamento gravado.");
  const usarTexto=(v:unknown)=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
  const pendentes=[...itens.rows];
  for(const declarado of declarados){
    const quantidade=Number(declarado?.quantidade);
    const codigo=usarTexto(declarado?.codigo);
    const produtoId=String(declarado?.produto_id??"");
    const nome=usarTexto(declarado?.descricao??declarado?.produto??declarado?.nome);
    const idx=pendentes.findIndex((i:any)=>
      Number(i.quantidade)===quantidade &&
      ((codigo && codigo===usarTexto(i.codigo)) ||
       (produtoId && produtoId===String(i.produto_id??"")) ||
       (nome && nome===usarTexto(i.descricao)))
    );
    if(idx<0)throw new Error("Modelo ou quantidade diferente dos dados confirmados.");
    if(args.chaveExecucao){
      const gravado=pendentes[idx];
      if(Number(gravado.valor_unitario)!==Number(declarado.valor_unitario)||Number(gravado.subtotal)!==Number(declarado.subtotal)||Number(gravado.desconto||0)!==0)
        throw new Error("Preço gravado mudou após a confirmação.");
    }
    pendentes.splice(idx,1);
  }
  const resposta=await renderizarOrcamentoPdf(o,itens,empresa,whatsapp);
  if(!resposta.ok)throw new Error("Falha ao renderizar PDF do orçamento.");
  const bytes=Buffer.from(await resposta.arrayBuffer());
  if(args.chaveExecucao&&bytes.subarray(0,5).toString()!=="%PDF-")throw new Error("Documento renderizado não é um PDF válido.");
  await validarSnapshot();
  const jaEnviado= args.chaveExecucao ? await db.query(`
    SELECT 1 FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND tipo='DOCUMENT'
      AND raw_json->>'chave_execucao'=$2 AND excluido_em IS NULL LIMIT 1
  `,[args.threadId,args.chaveExecucao]) : await db.query(`
    SELECT 1 FROM whatsapp_thread_mensagens
    WHERE thread_id=$1 AND tipo='DOCUMENT'
      AND nome_arquivo=$2 AND excluido_em IS NULL LIMIT 1
  `,[args.threadId,nomeArquivoOrcamento(o)]);
  if(jaEnviado.rowCount){
    // Reconciliar envios antigos confirmados sem reenviar documento.
    // Não alterar estados avançados nem substituir a etiqueta se houve follow-up.
    const recuperado=await db.query(`
      UPDATE processos SET status='EM_NEGOCIACAO',atualizado_em=now()
      WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true
        AND status IN ('EM_ABERTO','PROPOSTA_ENVIADA')
      RETURNING id
    `,[id]);
    // O status já pode estar em negociação enquanto a etiqueta ficou na etapa anterior.
    // Reparar apenas quando o orçamento ainda está nessa fase comercial.
    const situacao=await db.query(`
      SELECT status FROM processos WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true LIMIT 1
    `,[id]);
    if(situacao.rows[0]?.status==='EM_NEGOCIACAO'){
      await definirEtiquetaEtapaWhatsapp(args.threadId,'EM NEGOCIAÇÃO');
    }
    return {enviado:true,repetido:true};
  }
  const filename=nomeArquivoOrcamento(o);
  const caption=filename.replace(/\.pdf$/i,"");
  const envio=await enviarDocumentoWhatsapp({waId:args.waId,bytes,filename,mimeType:"application/pdf",caption,phoneNumberIdOverride:args.phoneNumberId,
    ...(args.chaveExecucao?{options:{automatico:true,origem:"FLUXO_PUBLICADO_ESTRITO"},validarAntesEnvio:validarSnapshot}:{})});
  const metaId=String(envio?.messages?.[0]?.id||"");
  if(!metaId)throw new Error("WhatsApp Meta não confirmou o envio do PDF; não registrar como enviado.");
  const registroEnvio={...envio,pdf_base64:bytes.toString("base64")};
  await db.query(`
    INSERT INTO whatsapp_thread_mensagens
    (thread_id,meta_message_id,direcao,tipo,texto,mime_type,nome_arquivo,status,raw_json,media_id)
    VALUES ($1,$2,'SAIDA','DOCUMENT',$3,'application/pdf',$4,'ENVIADA',$5,$6)
  `,[args.threadId,metaId,caption,filename,args.chaveExecucao?{...registroEnvio,origem:"FLUXO_PUBLICADO_ESTRITO",bloco:"gerar-orcamento-pdf",processo_id:id,chave_execucao:args.chaveExecucao}:registroEnvio,envio.media_id||null]);
  // Somente após a confirmação Meta e registro do documento.
  // A atualização é monotônica: nunca reabrir orçamento já aprovado/cancelado.
  const proposta=await db.query(`
    UPDATE processos SET status='EM_NEGOCIACAO',atualizado_em=now()
    WHERE id=$1 AND fase='ORCAMENTO' AND ativo=true AND status IN ('EM_ABERTO','PROPOSTA_ENVIADA')
    RETURNING id
  `,[id]);
  if(proposta.rowCount){
    await db.query(`
      INSERT INTO processo_historico
      (processo_id,tipo_evento,descricao,dados_novos)
      VALUES ($1,'ORCAMENTO_ENVIADO',$2,$3)
    `,[id,"Orçamento enviado automaticamente pelo WhatsApp",{
      thread_id:args.threadId,meta_message_id:metaId,arquivo:filename,origem:"FLUXO_PUBLICADO_ESTRITO"
    }]).catch(()=>{});
  }
  await definirEtiquetaEtapaWhatsapp(args.threadId,'EM NEGOCIAÇÃO',{pdfConfirmado:true});
  return {enviado:true,repetido:false};
}



