import { db } from "@/lib/db";
import { enviarTextoWhatsapp, metaWhatsappConfigured } from "@/lib/meta-whatsapp";
import { ensureWhatsappSchema } from "@/lib/ensure-whatsapp-schema";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

type FollowupConfig={
  id:string;
  contexto:"ORCAMENTO"|"REPOSICAO";
  horas:number;
  texto:string;
  ativo:boolean;
};

async function ensureFollowupSchema(){
  await Promise.all([ensureWhatsappSchema(),ensureWhatsappInboxSchema()]);
  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_followup_envios(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      thread_id uuid NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
      followup_id text NOT NULL,
      base_message_id uuid NOT NULL REFERENCES whatsapp_thread_mensagens(id) ON DELETE CASCADE,
      mensagem_id uuid REFERENCES whatsapp_thread_mensagens(id) ON DELETE SET NULL,
      enviado_em timestamptz NOT NULL DEFAULT now(),
      UNIQUE(thread_id,followup_id,base_message_id)
    )
  `);
}

function contextoDasEtiquetas(nomes:string[]){
  const set=new Set(nomes.map(x=>String(x).trim().toUpperCase()));
  if(set.has("REPOSIÇÃO"))return "REPOSICAO" as const;
  if(set.has("GERAR ORÇAMENTO")||set.has("EM NEGOCIAÇÃO")||set.has("AGUARDANDO PAGAMENTO"))return "ORCAMENTO" as const;
  return null;
}

export async function executarFollowupsWhatsapp(){
  await ensureFollowupSchema();
  const cfgR=await db.query(`
    SELECT automacao_ativa,ia_24h,fluxo_ia_ativo,followups_ativos,followups_config
    FROM whatsapp_configuracao
    WHERE id=1
    LIMIT 1
  `);
  const cfg=cfgR.rows[0]??{};
  if(cfg.automacao_ativa!==true||cfg.ia_24h!==true||cfg.fluxo_ia_ativo!==true||cfg.followups_ativos!==true){
    return {ok:true,ignorados:true,enviados:0};
  }
  if(!metaWhatsappConfigured())return {ok:false,erro:"Meta não configurada.",enviados:0};

  const followups=(Array.isArray(cfg.followups_config)?cfg.followups_config:[]) as FollowupConfig[];
  const ativos=followups.filter(f=>f?.ativo!==false&&Number(f?.horas)>0&&String(f?.texto||"").trim());
  if(!ativos.length)return {ok:true,enviados:0};

  // Uma execução por vez no banco, mesmo com vários containers/agendadores.
  const mutex=await db.connect();
  let lockObtido=false;
  try{
    const lock=await mutex.query("SELECT pg_try_advisory_lock(237019, 240072) AS obtido");
    lockObtido=lock.rows[0]?.obtido===true;
    if(!lockObtido)return {ok:true,ignorados:true,motivo:"EXECUCAO_CONCORRENTE",enviados:0};

  const threads=await db.query(`
    SELECT
      t.id,t.wa_id,t.modo_atendimento,t.status_atendimento,
      COALESCE((
        SELECT array_agg(e.nome)
        FROM whatsapp_thread_etiquetas wte
        JOIN whatsapp_etiquetas e ON e.id=wte.etiqueta_id AND e.ativo=true
        WHERE wte.thread_id=t.id
      ),ARRAY[]::text[]) AS etiquetas,
      base.id AS base_message_id,
      base.criado_em AS base_criado_em
    FROM whatsapp_threads t
    JOIN LATERAL (
      SELECT m.id,m.criado_em
      FROM whatsapp_thread_mensagens m
      WHERE m.thread_id=t.id
        AND m.direcao='SAIDA'
        AND COALESCE(m.raw_json->>'origem','')<>'FOLLOWUP'
      ORDER BY m.criado_em DESC
      LIMIT 1
    ) base ON true
    WHERE t.ativo=true
      AND t.modo_atendimento='IA'
      AND COALESCE((to_jsonb(t)->>'atendimento_encerrado')::boolean,false)=false
      AND COALESCE(t.status_atendimento,'ABERTO') NOT IN ('AGUARDANDO_HUMANO','ENCERRADO')
      AND NOT EXISTS (
        SELECT 1
        FROM whatsapp_thread_mensagens entrada
        WHERE entrada.thread_id=t.id
          AND entrada.direcao='ENTRADA'
          AND entrada.criado_em>base.criado_em
      )
      AND NOT EXISTS (
        SELECT 1
        FROM whatsapp_thread_etiquetas wte2
        JOIN whatsapp_etiquetas e2 ON e2.id=wte2.etiqueta_id
        WHERE wte2.thread_id=t.id
          AND upper(e2.nome) IN ('MATERIAL ENTREGUE','PEDIDO CONCLUIDO','CANCELADO')
      )
  `);

  let enviados=0;
  const agora=Date.now();
  for(const t of threads.rows){
    const contexto=contextoDasEtiquetas(Array.isArray(t.etiquetas)?t.etiquetas:[]);
    if(!contexto)continue;
    // Se houve uma tentativa cuja resposta da Meta é incerta, não continuar
    // para o follow-up seguinte até a equipe conferir essa reserva.
    const incerto=await db.query(`
      SELECT 1 FROM whatsapp_followup_envios
      WHERE thread_id=$1 AND base_message_id=$2 AND mensagem_id IS NULL
      LIMIT 1
    `,[t.id,t.base_message_id]);
    if(incerto.rowCount)continue;
    const idadeHoras=(agora-new Date(t.base_criado_em).getTime())/3600000;
    const candidatos=ativos
      .filter(f=>f.contexto===contexto&&idadeHoras>=Number(f.horas))
      .sort((a,b)=>Number(a.horas)-Number(b.horas));

    for(const f of candidatos){
      // Antes de qualquer envio, reservar atomicamente a chave idempotente.
      // Em falha/incerteza na API, a reserva fica retida: não reenviar
      // automaticamente uma mensagem que pode ter sido aceita pelo WhatsApp.
      const ja=await db.query(`
        SELECT 1 FROM whatsapp_followup_envios
        WHERE thread_id=$1 AND followup_id=$2 AND base_message_id=$3
        LIMIT 1
      `,[t.id,String(f.id),t.base_message_id]);
      if(ja.rowCount)continue;

      // A busca inicial pode estar desatualizada: uma resposta pode chegar
      // durante o cron. Nunca enviar após entrada do cliente.
      const aindaElegivel=await db.query(`
        SELECT 1 FROM whatsapp_threads t
        WHERE t.id=$1
          AND t.ativo=true
          AND t.modo_atendimento='IA'
      AND COALESCE((to_jsonb(t)->>'atendimento_encerrado')::boolean,false)=false
          AND COALESCE(t.status_atendimento,'ABERTO') NOT IN ('AGUARDANDO_HUMANO','ENCERRADO')
          AND NOT EXISTS (
            SELECT 1 FROM whatsapp_thread_mensagens entrada
            WHERE entrada.thread_id=t.id AND entrada.direcao='ENTRADA'
              AND entrada.criado_em>(SELECT criado_em FROM whatsapp_thread_mensagens WHERE id=$2)
          )
        LIMIT 1
      `,[t.id,t.base_message_id]);
      if(!aindaElegivel.rowCount)break;

      // Revalidar Chave Geral e configurações imediatamente antes de reservar.
      const portas=await db.query(`
        SELECT 1 FROM whatsapp_configuracao
        WHERE id=1 AND automacao_ativa=true AND ia_24h=true AND fluxo_ia_ativo=true
          AND followups_ativos=true LIMIT 1
      `);
      if(!portas.rowCount)break;
      const reserva=await db.query(`
        INSERT INTO whatsapp_followup_envios(thread_id,followup_id,base_message_id)
        VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id
      `,[t.id,String(f.id),t.base_message_id]);
      if(!reserva.rowCount)continue;
      const reservaId=reserva.rows[0].id;
      try{
        const result=await enviarTextoWhatsapp(
          t.wa_id,
          String(f.texto).trim(),
          undefined,
          {automatico:true,origem:"FOLLOWUP"}
        );
        if(result?.blocked===true||!result?.messages?.[0]?.id){
          throw new Error("Meta não confirmou o envio do follow-up; reserva mantida para conferência.");
        }
        const msg=await db.query(`
          INSERT INTO whatsapp_thread_mensagens
            (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
          VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
          RETURNING id
        `,[
          t.id,
          result?.messages?.[0]?.id??null,
          String(f.texto).trim(),
          {...result,origem:"FOLLOWUP",followup_id:String(f.id),base_message_id:t.base_message_id}
        ]);
        await db.query(`
          UPDATE whatsapp_followup_envios
          SET mensagem_id=$2,enviado_em=now()
          WHERE id=$1
        `,[reservaId,msg.rows[0]?.id??null]);
        await db.query(
          "UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
          [String(f.texto).trim(),t.id]
        );
        await db.query(`UPDATE processos p SET status='AGUARDANDO_CLIENTE',atualizado_em=now()
          FROM whatsapp_threads t WHERE t.id=$1 AND p.id=t.processo_id AND p.ativo=true
          AND p.fase='ORCAMENTO' AND p.status IN ('EM_NEGOCIACAO','PROPOSTA_ENVIADA')`,[t.id]);
        enviados++;
        // Nunca disparar 24h e 72h no mesmo ciclo. O próximo cron só envia
        // o próximo lembrete se o cliente continuar sem responder.
        break;
      }catch(error:any){
        console.warn("[whatsapp-followup-reserva-retida-sem-reenvio]",JSON.stringify({reservaId,threadId:t.id,followupId:f.id,erro:String(error?.message??error)}));
        // Falha de rede pode ocorrer depois de a Meta aceitar o envio.
        // Não liberar a reserva automaticamente: exige conferência manual.
        // Não tentar o lembrete seguinte enquanto este envio for incerto.
        break;
      }
    }
  }

  return {ok:true,enviados,analisadas:threads.rowCount||0};
  }finally{
    if(lockObtido)await mutex.query("SELECT pg_advisory_unlock(237019, 240072)").catch(()=>{});
    mutex.release();
  }
}
