import { db } from "@/lib/db";

let ready = false;

export async function ensureWhatsappSchema() {
  if (ready) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_configuracao (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      numero TEXT NOT NULL DEFAULT '+55 71 98831-3337',
      ia_24h BOOLEAN NOT NULL DEFAULT true,
      automacao_ativa BOOLEAN NOT NULL DEFAULT true,
      comandos_ativos BOOLEAN NOT NULL DEFAULT false,
      mensagens_automaticas_ativas BOOLEAN NOT NULL DEFAULT false,
      fluxo_ia_ativo BOOLEAN NOT NULL DEFAULT false,
      followups_ativos BOOLEAN NOT NULL DEFAULT false,
      followups_config JSONB NOT NULL DEFAULT '[
        {"id":"orcamento-24h","contexto":"ORCAMENTO","horas":24,"texto":"Oi! 😊 Passando só para lembrar que fiquei aguardando as informações para preparar seu orçamento.\n\nQuando puder, me envie os dados e seguimos por aqui.","ativo":true},
        {"id":"orcamento-72h","contexto":"ORCAMENTO","horas":72,"texto":"Oi! 😊 Vi que não conseguimos concluir seu orçamento.\n\nSem problema! Quando quiser continuar, é só me chamar por aqui que retomamos de onde paramos.","ativo":true},
        {"id":"reposicao-24h","contexto":"REPOSICAO","horas":24,"texto":"Oi! 😊 Passando só para lembrar que fiquei aguardando as informações para preparar sua reposição.\n\nQuando puder, me envie os dados e seguimos por aqui.","ativo":true},
        {"id":"reposicao-72h","contexto":"REPOSICAO","horas":72,"texto":"Oi! 😊 Vi que não conseguimos concluir sua solicitação de reposição.\n\nSem problema! Quando quiser continuar, é só me chamar por aqui que retomamos de onde paramos.","ativo":true}
      ]'::jsonb,
      arquitetura_ia_v2_inicializada BOOLEAN NOT NULL DEFAULT false,
      humano_seg_sex_inicio TIME NOT NULL DEFAULT '08:00',
      humano_seg_sex_fim TIME NOT NULL DEFAULT '18:00',
      humano_sab_inicio TIME NOT NULL DEFAULT '08:00',
      humano_sab_fim TIME NOT NULL DEFAULT '14:00',
      humano_domingo BOOLEAN NOT NULL DEFAULT false,
      timezone TEXT NOT NULL DEFAULT 'America/Bahia',
      provedor TEXT NOT NULL DEFAULT 'META_CLOUD_API',
      conectado BOOLEAN NOT NULL DEFAULT false,
      phone_number_id TEXT,
      waba_id TEXT,
      pix_chave TEXT,
      pix_titular TEXT,
      pix_cnpj TEXT,
      pix_banco TEXT,
      atualizado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    ALTER TABLE whatsapp_configuracao ADD COLUMN IF NOT EXISTS automacao_ativa BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE whatsapp_configuracao ADD COLUMN IF NOT EXISTS comandos_ativos BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE whatsapp_configuracao ADD COLUMN IF NOT EXISTS mensagens_automaticas_ativas BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE whatsapp_configuracao ADD COLUMN IF NOT EXISTS fluxo_ia_ativo BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE whatsapp_configuracao ADD COLUMN IF NOT EXISTS followups_ativos BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE whatsapp_configuracao ADD COLUMN IF NOT EXISTS followups_config JSONB NOT NULL DEFAULT '[
      {"id":"orcamento-24h","contexto":"ORCAMENTO","horas":24,"texto":"Oi! 😊 Passando só para lembrar que fiquei aguardando as informações para preparar seu orçamento.\n\nQuando puder, me envie os dados e seguimos por aqui.","ativo":true},
      {"id":"orcamento-72h","contexto":"ORCAMENTO","horas":72,"texto":"Oi! 😊 Vi que não conseguimos concluir seu orçamento.\n\nSem problema! Quando quiser continuar, é só me chamar por aqui que retomamos de onde paramos.","ativo":true},
      {"id":"reposicao-24h","contexto":"REPOSICAO","horas":24,"texto":"Oi! 😊 Passando só para lembrar que fiquei aguardando as informações para preparar sua reposição.\n\nQuando puder, me envie os dados e seguimos por aqui.","ativo":true},
      {"id":"reposicao-72h","contexto":"REPOSICAO","horas":72,"texto":"Oi! 😊 Vi que não conseguimos concluir sua solicitação de reposição.\n\nSem problema! Quando quiser continuar, é só me chamar por aqui que retomamos de onde paramos.","ativo":true}
    ]'::jsonb;
    ALTER TABLE whatsapp_configuracao ADD COLUMN IF NOT EXISTS arquitetura_ia_v2_inicializada BOOLEAN NOT NULL DEFAULT false;

    INSERT INTO whatsapp_configuracao (
      id, numero, ia_24h,
      humano_seg_sex_inicio, humano_seg_sex_fim,
      humano_sab_inicio, humano_sab_fim,
      humano_domingo, timezone, provedor, conectado
    )
    VALUES (
      1, '+55 71 98831-3337', true,
      '08:00', '18:00',
      '08:00', '14:00',
      false, 'America/Bahia', 'META_CLOUD_API', false
    )
    ON CONFLICT (id) DO NOTHING;

    UPDATE whatsapp_configuracao
       SET automacao_ativa=false,
           ia_24h=false,
           comandos_ativos=false,
           mensagens_automaticas_ativas=false,
           fluxo_ia_ativo=false,
           followups_ativos=false,
           arquitetura_ia_v2_inicializada=true,
           atualizado_em=now()
     WHERE id=1
       AND arquitetura_ia_v2_inicializada=false;
  `);

  const pixChave=process.env.PIX_CHAVE;
  const pixTitular=process.env.PIX_TITULAR;
  const pixCnpj=process.env.PIX_CNPJ;
  const pixBanco=process.env.PIX_BANCO;

  if(pixChave || pixTitular || pixCnpj || pixBanco){
    await db.query(
      `UPDATE whatsapp_configuracao SET
        pix_chave=COALESCE($1,pix_chave),
        pix_titular=COALESCE($2,pix_titular),
        pix_cnpj=COALESCE($3,pix_cnpj),
        pix_banco=COALESCE($4,pix_banco),
        atualizado_em=now()
       WHERE id=1`,
      [pixChave||null,pixTitular||null,pixCnpj||null,pixBanco||null]
    );
  }

  ready = true;
}
