import { db } from "@/lib/db";

let ready=false;

export async function ensureWhatsappInboxSchema(){
  if(ready)return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_threads (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      wa_id TEXT UNIQUE NOT NULL,
      phone_number_id TEXT,
      nome TEXT,
      cliente_id UUID REFERENCES clientes(id) ON DELETE SET NULL,
      processo_id UUID REFERENCES processos(id) ON DELETE SET NULL,
      modo_atendimento TEXT NOT NULL DEFAULT 'IA',
      status_atendimento TEXT NOT NULL DEFAULT 'ABERTO',
      aguardando_humano BOOLEAN NOT NULL DEFAULT false,
      motivo_humano TEXT,
      erro_ia TEXT,
      resumo_ia TEXT,
      dados_coletados JSONB NOT NULL DEFAULT '{}'::jsonb,
      ultima_mensagem TEXT,
      ultima_mensagem_em TIMESTAMPTZ,
      nao_lidas INTEGER NOT NULL DEFAULT 0,
      ativo BOOLEAN NOT NULL DEFAULT true,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS phone_number_id TEXT;
    ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS aguardando_humano BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS motivo_humano TEXT;
    ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS erro_ia TEXT;

    CREATE INDEX IF NOT EXISTS idx_whatsapp_threads_ultima
      ON whatsapp_threads(ultima_mensagem_em DESC);

    ALTER TABLE clientes ADD COLUMN IF NOT EXISTS foto_url TEXT;

    CREATE TABLE IF NOT EXISTS whatsapp_etiquetas (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      nome TEXT UNIQUE NOT NULL,
      cor TEXT NOT NULL DEFAULT '#64748B',
      ativo BOOLEAN NOT NULL DEFAULT true,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    ALTER TABLE whatsapp_etiquetas ADD COLUMN IF NOT EXISTS cor TEXT NOT NULL DEFAULT '#64748B';

    INSERT INTO whatsapp_etiquetas(nome,cor,ativo) VALUES
      ('Novo contato','#2563EB',true),
      ('Orçamento','#7C3AED',true),
      ('Aguardando cliente','#F59E0B',true),
      ('Prioridade','#DC2626',true),
      ('Layout / Arte','#EC4899',true),
      ('Pagamento pendente','#EA580C',true),
      ('Em produção','#0891B2',true),
      ('Pós-venda','#16A34A',true)
    ON CONFLICT (nome) DO UPDATE SET cor=EXCLUDED.cor,ativo=true;

    CREATE TABLE IF NOT EXISTS whatsapp_thread_etiquetas (
      thread_id UUID NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
      etiqueta_id UUID NOT NULL REFERENCES whatsapp_etiquetas(id) ON DELETE CASCADE,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (thread_id,etiqueta_id)
    );

    CREATE INDEX IF NOT EXISTS idx_whatsapp_thread_etiquetas_thread
      ON whatsapp_thread_etiquetas(thread_id);

    CREATE INDEX IF NOT EXISTS idx_whatsapp_thread_etiquetas_etiqueta
      ON whatsapp_thread_etiquetas(etiqueta_id);

    INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
    SELECT t.id,e.id
    FROM whatsapp_threads t
    JOIN processos p ON p.id=t.processo_id
    JOIN whatsapp_etiquetas e ON e.nome='Orçamento' AND e.ativo=true
    WHERE p.ativo=true
      AND p.fase='ORCAMENTO'
    ON CONFLICT DO NOTHING;

    CREATE TABLE IF NOT EXISTS whatsapp_thread_mensagens (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      thread_id UUID NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
      meta_message_id TEXT UNIQUE,
      direcao TEXT NOT NULL CHECK (direcao IN ('ENTRADA','SAIDA')),
      tipo TEXT NOT NULL DEFAULT 'TEXT',
      texto TEXT,
      media_id TEXT,
      media_path TEXT,
      mime_type TEXT,
      nome_arquivo TEXT,
      status TEXT,
      enviado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      enviado_por_nome TEXT,
      raw_json JSONB,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    ALTER TABLE whatsapp_thread_mensagens ADD COLUMN IF NOT EXISTS enviado_por_nome TEXT;

    CREATE INDEX IF NOT EXISTS idx_whatsapp_mensagens_thread
      ON whatsapp_thread_mensagens(thread_id,criado_em);

    CREATE TABLE IF NOT EXISTS whatsapp_webhook_eventos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      payload JSONB NOT NULL,
      processado BOOLEAN NOT NULL DEFAULT false,
      erro TEXT,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      processado_em TIMESTAMPTZ
    );
  `);

  ready=true;
}
