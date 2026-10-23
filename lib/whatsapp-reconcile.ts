import { db } from "@/lib/db";
import { baixarMidiaWhatsapp } from "@/lib/meta-whatsapp-media";
import { classificarArquivoWhatsapp } from "@/lib/whatsapp-automation";
import { classificarImagemPagamentoWhatsapp } from "@/lib/whatsapp-payment-vision";
import { garantirEtiquetasComerciaisWhatsapp, definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";
import { registrarPagamentoWhatsappAutomatico } from "@/lib/whatsapp-payment-register";

let running=false;
let lastRun=0;

async function promoverParaVenda(processoId:string){
  const r=await db.query(`
    UPDATE processos
       SET fase='VENDA',
           status='LAYOUT_APROVACAO',
           data_fechamento=COALESCE(data_fechamento,now()),
           atualizado_em=now()
     WHERE id=$1 AND ativo=true AND fase='ORCAMENTO'
     RETURNING id,numero
  `,[processoId]);
  return r.rows[0]??null;
}

async function etiqueta(threadId:string,p:any|null){
  const aplicar=(nome:string)=>definirEtiquetaEtapaWhatsapp(threadId,nome,{reconciliacao:true});
  // Conversa sem orçamento/pedido começa sem etapa comercial.
  // "GERAR ORÇAMENTO" só deve nascer de intenção comercial real ou ação manual.
  if(!p)return;
  if(p.fase==="VENDA"){
    if(["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"].includes(String(p.status||"").toUpperCase())){
      return aplicar("EM PRODUÇÃO");
    }
    return aplicar("LAYOUT EM DESENVOLVIMENTO");
  }
  if(["PROPOSTA_ENVIADA","EM_NEGOCIACAO"].includes(String(p.status||"").toUpperCase())){
    return aplicar("EM NEGOCIAÇÃO");
  }
  return aplicar("GERAR ORÇAMENTO");
}

export async function reconciliarWhatsappOperacao(opts?:{force?:boolean;maxMidias?:number}){
  const now=Date.now();
  if(running)return {ok:true,ignorado:"em_execucao"};
  if(!opts?.force&&now-lastRun<120000)return {ok:true,ignorado:"intervalo"};
  running=true;lastRun=now;
  const resumo={threads:0,iaReativada:0,midiasRevisadas:0,pagamentosDetectados:0,convertidos:0,erros:0};

  try{
    const autoCfg=await db.query("SELECT automacao_ativa,ia_24h,fluxo_ia_ativo FROM whatsapp_configuracao WHERE id=1");
    const cfg=autoCfg.rows[0]??{};
    if(cfg.automacao_ativa!==true){
      console.info("[whatsapp-reconcile] ignorado: Chave Geral desativada");
      return {ok:true,ignorado:"chave_geral_desativada",...resumo};
    }

    await garantirEtiquetasComerciaisWhatsapp();
    // Corrige proposta já enviada, sem reenviar o documento.
    await db.query(`
      UPDATE processos p SET status='EM_NEGOCIACAO',atualizado_em=now()
      WHERE p.fase='ORCAMENTO' AND p.ativo=true AND p.status IN ('EM_ABERTO','PROPOSTA_ENVIADA')
        AND EXISTS(SELECT 1 FROM whatsapp_threads t JOIN whatsapp_thread_mensagens m ON m.thread_id=t.id
          WHERE t.processo_id=p.id AND m.direcao='SAIDA' AND m.tipo='DOCUMENT' AND m.excluido_em IS NULL
            AND m.meta_message_id IS NOT NULL AND m.status IN ('ENVIADA','ENTREGUE','LIDA')
            AND (m.raw_json->>'processo_id'=p.id::text OR m.nome_arquivo LIKE '#'||p.numero::text||' - %.pdf'))
    `);

    // Remove falso positivo legado: conversas sem processo não devem aparecer
    // automaticamente como "GERAR ORÇAMENTO".
    await db.query(`
      DELETE FROM whatsapp_thread_etiquetas wte
      USING whatsapp_etiquetas e, whatsapp_threads t
      WHERE wte.etiqueta_id=e.id
        AND wte.thread_id=t.id
        AND e.nome='GERAR ORÇAMENTO'
        AND t.processo_id IS NULL
        AND t.etapa_etiqueta_manual=false
    `);

    const iaGlobalAtiva=cfg.automacao_ativa===true && cfg.ia_24h===true && cfg.fluxo_ia_ativo===true;

    const reativadas=iaGlobalAtiva?await db.query(`
      UPDATE whatsapp_threads t
         SET modo_atendimento='IA',atualizado_em=now()
       WHERE t.ativo=true
         AND t.modo_atendimento='HUMANO'
         AND COALESCE(t.aguardando_humano,false)=false
         AND EXISTS (
           SELECT 1 FROM whatsapp_thread_mensagens m
           WHERE m.id=(
             SELECT m2.id FROM whatsapp_thread_mensagens m2
             WHERE m2.thread_id=t.id AND m2.direcao='SAIDA'
             ORDER BY m2.criado_em DESC LIMIT 1
           )
           AND m.raw_json->>'origem'='WHATSAPP_BUSINESS_APP'
         )
      RETURNING id
    `):({rowCount:0,rows:[]} as any);
    resumo.iaReativada=reativadas.rowCount||0;

    const threads=await db.query(`
      SELECT t.id,t.processo_id,p.fase,p.status,p.numero,p.valor_pago,p.status_financeiro
      FROM whatsapp_threads t
      LEFT JOIN processos p ON p.id=t.processo_id AND p.ativo=true
      WHERE t.ativo=true
    `);
    resumo.threads=threads.rowCount||0;
    for(const t of threads.rows){
      try{await etiqueta(t.id,t.processo_id?t:null)}catch{resumo.erros++}
    }

    const comprovados=await db.query(`
      SELECT DISTINCT t.id thread_id,p.id processo_id
      FROM whatsapp_threads t
      JOIN processos p ON p.id=t.processo_id AND p.ativo=true AND p.fase='ORCAMENTO'
      WHERE EXISTS (SELECT 1 FROM whatsapp_arquivos_classificados a WHERE a.processo_id=p.id AND a.tipo='PAGAMENTO')
         OR EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.processo_id=p.id AND pg.comprovante_path IS NOT NULL)
    `).catch(()=>({rows:[]} as any));
    for(const x of comprovados.rows){
      try{
        if(await promoverParaVenda(x.processo_id))resumo.convertidos++;
        await definirEtiquetaEtapaWhatsapp(x.thread_id,"LAYOUT EM DESENVOLVIMENTO");
      }catch{resumo.erros++}
    }

    await db.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_midia_revisoes(
        mensagem_id uuid PRIMARY KEY REFERENCES whatsapp_thread_mensagens(id) ON DELETE CASCADE,
        resultado text NOT NULL,
        confianca numeric(5,2),
        motivo text,
        revisado_em timestamptz NOT NULL DEFAULT now()
      )
    `);

    const midias=await db.query(`
      SELECT m.id,m.thread_id,m.media_id,m.media_path,m.mime_type,m.nome_arquivo,m.texto,
             t.processo_id,p.fase,p.valor_total,p.valor_pago,p.status_financeiro
      FROM whatsapp_thread_mensagens m
      JOIN whatsapp_threads t ON t.id=m.thread_id
      JOIN processos p ON p.id=t.processo_id AND p.ativo=true AND p.fase IN ('ORCAMENTO','VENDA')
      LEFT JOIN whatsapp_midia_revisoes r ON r.mensagem_id=m.id
      WHERE m.direcao='ENTRADA'
        AND m.tipo IN ('IMAGE','DOCUMENT')
        AND m.criado_em>now()-interval '45 days'
        AND COALESCE(p.status_financeiro,'PENDENTE')<>'PAGO'
        AND (r.mensagem_id IS NULL OR r.resultado='PAGAMENTO')
        AND NOT EXISTS (
          SELECT 1 FROM pagamentos pg
          WHERE pg.processo_id=p.id
            AND pg.comprovante_path IS NOT NULL
            AND pg.comprovante_path=m.media_path
        )
      ORDER BY m.criado_em DESC
      LIMIT $1
    `,[Number(opts?.maxMidias||30)]);

    for(const m of midias.rows){
      resumo.midiasRevisadas++;
      try{
        let cl=classificarArquivoWhatsapp({nomeArquivo:m.nome_arquivo,legenda:m.texto,mimeType:m.mime_type});
        let path=m.media_path as string|null;
        let mime=String(m.mime_type||"");
        if(cl.tipo!=="PAGAMENTO"&&m.media_id&&(mime.toLowerCase().startsWith("image/")||!mime)){
          if(!path){
            const media=await baixarMidiaWhatsapp(m.media_id);
            path=media.path;mime=media.mimeType;
            await db.query("UPDATE whatsapp_thread_mensagens SET media_path=$1,mime_type=COALESCE(mime_type,$2),nome_arquivo=COALESCE(nome_arquivo,$3) WHERE id=$4",[media.path,media.mimeType,media.filename,m.id]);
          }
          if(mime.toLowerCase().startsWith("image/")){
            const visual=await classificarImagemPagamentoWhatsapp({arquivoPath:path,mimeType:mime});
            if(visual.pagamento&&visual.confianca>=80){
              cl={tipo:"PAGAMENTO",confianca:visual.confianca,motivo:visual.motivo} as any;
              (cl as any).valor=visual.valor;
            }
          }
        }

        await db.query("INSERT INTO whatsapp_midia_revisoes(mensagem_id,resultado,confianca,motivo) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[m.id,cl.tipo,cl.confianca,cl.motivo]);

        if(cl.tipo==="PAGAMENTO"){
          resumo.pagamentosDetectados++;
          let visual:any=null;
          if(path&&mime.toLowerCase().startsWith("image/")){
            try{visual=await classificarImagemPagamentoWhatsapp({arquivoPath:path,mimeType:mime})}catch{}
          }

          if(path){
            await db.query(`
              INSERT INTO whatsapp_arquivos_classificados
                (conversa_id,mensagem_id,processo_id,tipo,nome_arquivo,mime_type,arquivo_path,legenda,classificacao_origem,confianca,anexado_automaticamente)
              VALUES($1,$2,$3,'PAGAMENTO',$4,$5,$6,$7,$8,$9,false)
            `,[
              m.thread_id,m.id,m.processo_id,m.nome_arquivo,mime,path,m.texto,
              cl.motivo.startsWith("Nome/")?"HEURISTICA":"IA_VISAO",cl.confianca
            ]).catch(()=>{});

            if(visual?.pagamento&&visual?.valor&&Number(visual.confianca)>=85){
              const reg=await registrarPagamentoWhatsappAutomatico({
                processoId:m.processo_id,
                conversaId:m.thread_id,
                mensagemId:m.id,
                valor:Number(visual.valor),
                confianca:Number(visual.confianca),
                nomeArquivo:m.nome_arquivo,
                mimeType:mime,
                arquivoPath:path,
                legenda:m.texto,
                origem:"IA_VISAO"
              });
              console.info("[whatsapp-payment-register]",JSON.stringify({
                processoId:m.processo_id,mensagemId:m.id,registrado:reg.registrado,
                valor:(reg as any).valor??null,status:(reg as any).statusFinanceiro??null,
                motivo:(reg as any).motivo??null
              }));
            }
          }

          if(await promoverParaVenda(m.processo_id))resumo.convertidos++;
          await definirEtiquetaEtapaWhatsapp(m.thread_id,"LAYOUT EM DESENVOLVIMENTO");
        }
      }catch(error:any){
        resumo.erros++;
        console.warn("[whatsapp-reconcile-media]",m.id,String(error?.message??error));
      }
    }

    console.info("[whatsapp-reconcile]",JSON.stringify(resumo));
    return {ok:true,...resumo};
  }finally{running=false}
}

