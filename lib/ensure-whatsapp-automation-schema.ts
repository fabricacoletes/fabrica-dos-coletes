import { db } from "@/lib/db";

let ready=false;

export async function ensureWhatsappAutomationSchema(){
  if(ready)return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_respostas_automaticas (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      codigo TEXT UNIQUE NOT NULL,
      comando TEXT,
      nome TEXT NOT NULL,
      gatilhos TEXT[] NOT NULL DEFAULT '{}',
      texto TEXT NOT NULL,
      automatico BOOLEAN NOT NULL DEFAULT true,
      ativo BOOLEAN NOT NULL DEFAULT true,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    ALTER TABLE whatsapp_respostas_automaticas ADD COLUMN IF NOT EXISTS comando TEXT;
    ALTER TABLE whatsapp_respostas_automaticas ADD COLUMN IF NOT EXISTS automatico BOOLEAN NOT NULL DEFAULT true;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_respostas_comando
      ON whatsapp_respostas_automaticas (lower(comando))
      WHERE comando IS NOT NULL;

    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    VALUES (
      'PIX_DADOS',
      '/pix',
      'Enviar Dados do PIX',
      ARRAY['manda o pix','me manda o pix','qual o pix','chave pix','pix por favor','manda a chave pix'],
      'Claro! Seguem os dados para pagamento via PIX:\n\nChave PIX: {chave_pix}\nNome: {titular_pix}\nCNPJ: {cnpj_pix}\nBanco: {banco_pix}\n\nApós o pagamento, envie o comprovante por aqui para anexarmos ao seu pedido.',
      true,
      true
    )
    ON CONFLICT (codigo) DO UPDATE SET
      comando=EXCLUDED.comando,
      nome=EXCLUDED.nome,
      gatilhos=EXCLUDED.gatilhos,
      texto=EXCLUDED.texto,
      automatico=EXCLUDED.automatico,
      ativo=true,
      atualizado_em=now();

    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    VALUES (
      'RETIRADA',
      '/retirada',
      'Informações de Retirada',
      ARRAY['onde retirar','endereço para retirada','endereco para retirada','local de retirada','onde fica a loja','onde vocês ficam','onde voces ficam'],
      '**A retirada pode ser feita em:** Fábrica dos Coletes · Estrada da Paciência, 55, Loja Térreo – Cajazeiras VIII – Salvador/BA – CEP 41.338-700. **Google Maps:** [abrir localização](https://www.google.com/maps/search/?api=1&query=Estrada+da+Paci%C3%AAncia%2C+55%2C+Cajazeiras+VIII%2C+Salvador%2C+BA%2C+41338-700). **Horário disponível para retirada:** de segunda a sexta, das 08:00 às 17:00, e aos sábados, das 08:00 às 12:00. Antes de se deslocar, aguarde a confirmação de que o material está disponível para retirada.',
      true,
      true
    )
    ON CONFLICT (codigo) DO UPDATE SET
      comando=EXCLUDED.comando,
      nome=EXCLUDED.nome,
      gatilhos=EXCLUDED.gatilhos,
      texto=EXCLUDED.texto,
      automatico=EXCLUDED.automatico,
      ativo=true,
      atualizado_em=now();

    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    VALUES (
      'HORARIO',
      '/horario',
      'Horário de Atendimento',
      ARRAY['horário de atendimento','horario de atendimento','qual o horário','qual o horario','vocês estão abertos','voces estao abertos','atendimento humano','que horas atendem'],
      'Nós temos um atendimento automatizado 24 horas. Nosso atendimento humanizado é de: Segunda e Sexta, das **08:00 às 18:00**, e os Sábado, das **08:00 às 14:00**. Aos Domingos, o atendimento humano fica indisponível.',
      true,
      true
    )
    ON CONFLICT (codigo) DO UPDATE SET
      comando=EXCLUDED.comando,
      nome=EXCLUDED.nome,
      gatilhos=EXCLUDED.gatilhos,
      texto=EXCLUDED.texto,
      automatico=EXCLUDED.automatico,
      ativo=true,
      atualizado_em=now();

    CREATE TABLE IF NOT EXISTS whatsapp_arquivos_classificados (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversa_id UUID REFERENCES conversas(id) ON DELETE SET NULL,
      mensagem_id UUID REFERENCES mensagens(id) ON DELETE SET NULL,
      processo_id UUID REFERENCES processos(id) ON DELETE SET NULL,
      pagamento_id UUID REFERENCES pagamentos(id) ON DELETE SET NULL,
      tipo TEXT NOT NULL DEFAULT 'OUTRO',
      nome_arquivo TEXT,
      mime_type TEXT,
      arquivo_path TEXT NOT NULL,
      legenda TEXT,
      classificacao_origem TEXT NOT NULL DEFAULT 'HEURISTICA',
      confianca NUMERIC(5,2),
      anexado_automaticamente BOOLEAN NOT NULL DEFAULT false,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_whatsapp_arquivos_processo
      ON whatsapp_arquivos_classificados(processo_id);

    CREATE INDEX IF NOT EXISTS idx_whatsapp_arquivos_tipo
      ON whatsapp_arquivos_classificados(tipo);

    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS modo_atendimento TEXT NOT NULL DEFAULT 'IA';
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS resumo_ia TEXT;
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS dados_coletados JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS aguardando_humano BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS atualizado_ia_em TIMESTAMPTZ;

    ALTER TABLE processo_arquivos ADD COLUMN IF NOT EXISTS categoria TEXT;
    ALTER TABLE processo_arquivos ADD COLUMN IF NOT EXISTS origem TEXT DEFAULT 'MANUAL';
    ALTER TABLE processo_arquivos ADD COLUMN IF NOT EXISTS mensagem_id UUID REFERENCES mensagens(id) ON DELETE SET NULL;
  `);

  ready=true;
}
