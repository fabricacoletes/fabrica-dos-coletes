import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { nomeArquivoOrcamento } from "@/lib/orcamento-filename";
import { db } from "@/lib/db";
import { renderizarOrcamentoPdf } from "@/lib/orcamento-pdf-renderer";
import { enviarDocumentoWhatsapp, metaWhatsappConfigured } from "@/lib/meta-whatsapp";

export async function enviarPdfOrcamentoConfirmado(args:{processoId:string;threadId:string;waId:string;phoneNumberId?:string|null;dadosConfirmados?:Record<string,any>}){
  if(!metaWhatsappConfigured())throw new Error("WhatsApp Meta não configurado.");
  const id=args.processoId;
  const [p,itens,empresa,whatsapp]=await Promise.all([
    db.query(`
      SELECT
        p.numero,p.data_criacao,p.prazo_dias_uteis,p.observacoes,p.valor_total,p.desconto_total,p.equipe_empresa,
        p.forma_pagamento,p.parcelas_cartao,p.data_prevista_entrega,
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
    db.query(`SELECT dados_coletados,resumo_ia FROM whatsapp_threads WHERE processo_id=$1 ORDER BY atualizado_em DESC LIMIT 1`,[id]).catch(()=>({rows:[] as any[]}))
  ]);

  const o=p.rows[0];
  if(!o)throw new Error("Orçamento não encontrado.");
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
    pendentes.splice(idx,1);
  }
  const resposta=await renderizarOrcamentoPdf(o,itens,empresa,whatsapp);
  if(!resposta.ok)throw new Error("Falha ao renderizar PDF do orçamento.");
  const bytes=Buffer.from(await resposta.arrayBuffer());
  const jaEnviado=await db.query(`
    SELECT 1 FROM whatsapp_thread_mensagens
    WHERE thread_id=$1 AND tipo='DOCUMENT'
      AND nome_arquivo=$2 AND excluido_em IS NULL LIMIT 1
  `,[args.threadId,nomeArquivoOrcamento(o)]);
  if(jaEnviado.rowCount)return {enviado:true,repetido:true};
  const filename=nomeArquivoOrcamento(o);
  const caption=filename.replace(/\.pdf$/i,"");
  const envio=await enviarDocumentoWhatsapp({waId:args.waId,bytes,filename,mimeType:"application/pdf",caption,phoneNumberIdOverride:args.phoneNumberId});
  const metaId=String(envio?.messages?.[0]?.id||"");
  if(!metaId)throw new Error("WhatsApp Meta não confirmou o envio do PDF; não registrar como enviado.");
  await db.query(`
    INSERT INTO whatsapp_thread_mensagens
    (thread_id,meta_message_id,direcao,tipo,texto,mime_type,nome_arquivo,status,raw_json)
    VALUES ($1,$2,'SAIDA','DOCUMENT',$3,'application/pdf',$4,'ENVIADA',$5)
  `,[args.threadId,metaId,caption,filename,envio]);
  return {enviado:true,repetido:false};
}
