import { db } from "@/lib/db";
import { processarMensagemIA } from "@/lib/whatsapp-ai";
import { enviarTextoWhatsapp, metaWhatsappConfigured } from "@/lib/meta-whatsapp";
import { definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";
import { whatsappAutomaticMessagingEnabled } from "@/lib/whatsapp-auto-reply";

export async function mapearConversasParadasPorFluxoAntigo(){
  const r=await db.query(`
    WITH ultima AS (
      SELECT DISTINCT ON (m.thread_id)
        m.thread_id,m.id,m.direcao,m.texto,m.criado_em,m.enviado_por
      FROM whatsapp_thread_mensagens m
      ORDER BY m.thread_id,m.criado_em DESC,m.id DESC
    )
    SELECT
      t.id AS thread_id,
      t.wa_id,
      t.phone_number_id,
      t.cliente_id,
      COALESCE(c.nome,t.nome,t.wa_id) AS cliente,
      p.id AS processo_id,
      p.numero,
      p.fase,
      p.status,
      u.id AS ultima_mensagem_id,
      u.texto AS ultima_mensagem,
      u.criado_em AS ultima_mensagem_em
    FROM whatsapp_threads t
    JOIN ultima u ON u.thread_id=t.id
    JOIN processos p ON p.id=t.processo_id AND p.ativo=true
    LEFT JOIN clientes c ON c.id=t.cliente_id
    WHERE t.ativo=true
      AND t.modo_atendimento='IA'
      AND COALESCE(t.ia_pausada_manual,false)=false
      AND COALESCE(t.aguardando_humano,false)=false
      AND p.fase='ORCAMENTO'
      AND u.direcao='SAIDA'
      AND u.enviado_por IS NULL
      AND u.criado_em < now()-interval '2 minutes'
      AND (
        u.texto ILIKE '%ficará com o vendedor%'
        OR u.texto ILIKE '%vendedor para continuidade%'
        OR u.texto ILIKE '%se houver alguma observação%'
        OR u.texto ILIKE '%se quiser, também posso anotar%'
        OR u.texto ILIKE '%se quiser, me diga também%'
        OR u.texto ILIKE '%caso eu precise de mais alguma informação%continuo falando%'
        OR u.texto ILIKE '%pode me enviar por aqui%'
        OR u.texto ILIKE '%quer me passar a quantidade e o nome do time%'
        OR u.texto ILIKE '%vou repassar sua solicitação para conferência com o vendedor%'
      )
    ORDER BY u.criado_em DESC
    LIMIT 200
  `);

  const resumo=r.rows.map((x:any)=>({
    threadId:x.thread_id,
    cliente:x.cliente,
    pedido:x.numero,
    status:x.status,
    ultimaMensagemEm:x.ultima_mensagem_em,
    trecho:String(x.ultima_mensagem||"").slice(0,180)
  }));

  console.info("[whatsapp-recovery-audit]",JSON.stringify({
    total:resumo.length,
    conversas:resumo
  }));

  return r.rows;
}

let recoveryRunning=false;

export async function recuperarConversasParadasPorFluxoAntigo(){
  if(recoveryRunning)return {ok:true,ignorado:"em_execucao"};
  if(!(await whatsappAutomaticMessagingEnabled())){
    console.info("[whatsapp-recovery] ignorado: IA/automação desativada");
    return {ok:true,ignorado:"ia_desativada"};
  }
  recoveryRunning=true;

  try{
    await db.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_retomadas_ia (
        thread_id uuid NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
        ultima_mensagem_id uuid NOT NULL REFERENCES whatsapp_thread_mensagens(id) ON DELETE CASCADE,
        processo_id uuid REFERENCES processos(id) ON DELETE SET NULL,
        status text NOT NULL DEFAULT 'PENDENTE',
        mensagem_enviada text,
        erro text,
        criado_em timestamptz NOT NULL DEFAULT now(),
        atualizado_em timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(thread_id,ultima_mensagem_id)
      )
    `);

    const candidatas=await mapearConversasParadasPorFluxoAntigo();
    const resultados:any[]=[];

    for(const x of candidatas.slice(0,10)){
      const ja=await db.query(
        "SELECT status FROM whatsapp_retomadas_ia WHERE thread_id=$1 AND ultima_mensagem_id=$2 LIMIT 1",
        [x.thread_id,x.ultima_mensagem_id]
      );
      if(ja.rowCount)continue;

      await db.query(`
        INSERT INTO whatsapp_retomadas_ia(thread_id,ultima_mensagem_id,processo_id,status)
        VALUES($1,$2,$3,'PROCESSANDO')
        ON CONFLICT DO NOTHING
      `,[x.thread_id,x.ultima_mensagem_id,x.processo_id]);

      try{
        const controle=await db.query(`
          UPDATE whatsapp_threads
             SET modo_atendimento='IA',
                 aguardando_humano=false,
                 motivo_humano=NULL,
                 status_atendimento='ABERTO',
                 atualizado_em=now()
           WHERE id=$1 AND COALESCE(ia_pausada_manual,false)=false
           RETURNING ia_controle_versao
        `,[x.thread_id]);
        if(!controle.rowCount)throw new Error("Conversa pausada manualmente.");

        const instrucao=[
          "RETOMADA AUTOMÁTICA DE ORÇAMENTO INTERROMPIDO PELO FLUXO ANTIGO.",
          "Não cumprimente novamente.",
          "Não diga que o vendedor dará continuidade.",
          "Não peça ao cliente para repetir dados.",
          "Analise todo o histórico e faça SOMENTE a próxima pergunta objetiva necessária para definir os produtos e concluir o orçamento/PDF.",
          "Se a categoria já estiver conhecida, apresente as variações reais dessa categoria do catálogo e peça uma escolha.",
          "Se o modelo já estiver definido, pergunte o próximo dado obrigatório conforme a automação do produto."
        ].join(" ");

        const ai=await processarMensagemIA(x.thread_id,instrucao);
        if(!ai?.resposta)throw new Error("IA não gerou mensagem de retomada.");

        const atual=await db.query("SELECT modo_atendimento,ia_pausada_manual,ia_controle_versao FROM whatsapp_threads WHERE id=$1 AND ativo=true",[x.thread_id]);
        if(!atual.rowCount || atual.rows[0].ia_pausada_manual || atual.rows[0].modo_atendimento!=="IA" || atual.rows[0].ia_controle_versao!==controle.rows[0].ia_controle_versao || !(await whatsappAutomaticMessagingEnabled()))throw new Error("Retomada cancelada pelo controle de IA.");
        if(!metaWhatsappConfigured())throw new Error("Meta WhatsApp não configurada.");

        const result=await enviarTextoWhatsapp(x.wa_id,ai.resposta,x.phone_number_id);

        await db.query(`
          INSERT INTO whatsapp_thread_mensagens
            (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
          VALUES($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
        `,[
          x.thread_id,
          result?.messages?.[0]?.id??null,
          ai.resposta,
          {...result,origem:"RECUPERACAO_FLUXO_IA"}
        ]);

        await db.query(`
          UPDATE whatsapp_threads
             SET resumo_ia=$1,
                 dados_coletados=$2,
                 ultima_mensagem=$3,
                 ultima_mensagem_em=now(),
                 atualizado_em=now()
           WHERE id=$4
        `,[ai.resumo,ai.dados_coletados,ai.resposta,x.thread_id]);

        await definirEtiquetaEtapaWhatsapp(x.thread_id,"GERAR ORÇAMENTO").catch(()=>{});

        await db.query(`
          UPDATE whatsapp_retomadas_ia
             SET status='ENVIADA',
                 mensagem_enviada=$1,
                 atualizado_em=now()
           WHERE thread_id=$2 AND ultima_mensagem_id=$3
        `,[ai.resposta,x.thread_id,x.ultima_mensagem_id]);

        resultados.push({
          cliente:x.cliente,
          pedido:x.numero,
          status:"ENVIADA",
          mensagem:ai.resposta
        });

        console.info("[whatsapp-recovery-sent]",JSON.stringify({
          cliente:x.cliente,
          pedido:x.numero,
          threadId:x.thread_id,
          mensagem:ai.resposta
        }));
      }catch(error:any){
        const erro=String(error?.message??error);
        await db.query(`
          UPDATE whatsapp_retomadas_ia
             SET status='ERRO',erro=$1,atualizado_em=now()
           WHERE thread_id=$2 AND ultima_mensagem_id=$3
        `,[erro,x.thread_id,x.ultima_mensagem_id]).catch(()=>{});
        resultados.push({cliente:x.cliente,pedido:x.numero,status:"ERRO",erro});
        console.error("[whatsapp-recovery-error]",JSON.stringify({
          cliente:x.cliente,pedido:x.numero,erro
        }));
      }
    }

    console.info("[whatsapp-recovery-run]",JSON.stringify({total:resultados.length,resultados}));
    return {ok:true,total:resultados.length,resultados};
  }finally{
    recoveryRunning=false;
  }
}


export async function auditarProcessoWhatsapp3000(){
  const r=await db.query(`
    SELECT
      p.id,p.numero,p.fase,p.status,p.equipe_empresa,p.valor_total,p.desconto_total,
      t.id AS thread_id,t.wa_id,t.dados_coletados,t.resumo_ia,
      COALESCE(json_agg(json_build_object(
        'id',pi.id,
        'produto_id',pi.produto_id,
        'descricao',pi.descricao,
        'quantidade',pi.quantidade,
        'valor_unitario',pi.valor_unitario,
        'subtotal',pi.subtotal
      ) ORDER BY pi.id) FILTER (WHERE pi.id IS NOT NULL),'[]'::json) AS itens
    FROM processos p
    LEFT JOIN whatsapp_threads t ON t.processo_id=p.id
    LEFT JOIN processo_itens pi ON pi.processo_id=p.id
    WHERE p.numero=3000 AND p.ativo=true
    GROUP BY p.id,t.id
    LIMIT 1
  `);
  console.info("[whatsapp-audit-3000]",JSON.stringify(r.rows[0]??null));
  return r.rows[0]??null;
}

