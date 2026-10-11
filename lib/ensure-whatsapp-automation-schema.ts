import { db } from "@/lib/db";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

let ready=false;

export async function ensureWhatsappAutomationSchema(){
  if(ready)return;
  await ensureWhatsappInboxSchema();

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
    ALTER TABLE whatsapp_respostas_automaticas ADD COLUMN IF NOT EXISTS arquivo_nome TEXT;
    ALTER TABLE whatsapp_respostas_automaticas ADD COLUMN IF NOT EXISTS arquivo_mime_type TEXT;
    ALTER TABLE whatsapp_respostas_automaticas ADD COLUMN IF NOT EXISTS arquivo_path TEXT;
    ALTER TABLE whatsapp_respostas_automaticas ADD COLUMN IF NOT EXISTS arquivo_tipo TEXT;
    CREATE TABLE IF NOT EXISTS whatsapp_respostas_excluidas (
      codigo TEXT PRIMARY KEY,
      excluido_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );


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
      'Claro! Seguem os dados para pagamento via PIX:\n\n**Chave PIX:** {chave_pix}\n**Titular:** {titular_pix}\n**CNPJ:** {cnpj_pix}\n**Banco:** {banco_pix}\n\nApós o pagamento, envie o comprovante por aqui. Assim que recebermos, vamos identificar e vincular o pagamento ao seu orçamento ou pedido.',
      true,
      true
    )
    ON CONFLICT (codigo) DO NOTHING;

    UPDATE whatsapp_respostas_automaticas
       SET texto='Claro! Seguem os dados para pagamento via PIX:\n\n**Chave PIX:** {chave_pix}\n**Titular:** {titular_pix}\n**CNPJ:** {cnpj_pix}\n**Banco:** {banco_pix}\n\nApós o pagamento, envie o comprovante por aqui. Assim que recebermos, vamos identificar e vincular o pagamento ao seu orçamento ou pedido.',
           atualizado_em=now()
     WHERE codigo='PIX_DADOS'
       AND texto='Claro! Seguem os dados para pagamento via PIX:\n\nChave PIX: {chave_pix}\nNome: {titular_pix}\nCNPJ: {cnpj_pix}\nBanco: {banco_pix}\n\nApós o pagamento, envie o comprovante por aqui para anexarmos ao seu pedido.';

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
    ON CONFLICT (codigo) DO NOTHING;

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
    ON CONFLICT (codigo) DO NOTHING;

    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    VALUES
      (
        'BOAS_VINDAS',
        '/boas-vindas',
        'Boas-vindas ao cliente',
        ARRAY[]::TEXT[],
        'Olá{saudacao_nome}! 👋 Seja bem-vindo(a) à Fábrica dos Coletes. Como posso ajudar? Se você quiser um orçamento, pode me dizer o nome do time/baba/empresa, quais itens deseja e as quantidades. Se já tiver informado algum desses dados, não precisa repetir.',
        true,true
      ),
      (
        'PEDIDO_VINCULADO',
        '/pedido-vinculado',
        'Confirmação de arquivo vinculado ao pedido',
        ARRAY[]::TEXT[],
        'Perfeito! Vou vincular o arquivo ao pedido #{numero_pedido}.',
        true,true
      ),
      (
        'PEDIDO_NAO_IDENTIFICADO',
        '/pedido-nao-identificado',
        'Pedido não identificado',
        ARRAY[]::TEXT[],
        'Não consegui identificar o pedido. Responda com o número da opção da lista ou com o número do pedido.',
        true,true
      ),
      (
        'ORCAMENTO_INICIADO',
        '/orcamento-iniciado',
        'Orçamento iniciado automaticamente',
        ARRAY[]::TEXT[],
        'Perfeito! Seu orçamento foi iniciado com o número **#{numero_orcamento}**. Caso eu precise de mais alguma informação para finalizar seu orçamento, continuo falando com você por aqui.',
        true,true
      ),
      (
        'HUMANO_DISPONIVEL',
        '/encaminhar-humano',
        'Encaminhamento para atendimento humano',
        ARRAY[]::TEXT[],
        'Vou encaminhar seu atendimento para nossa equipe. Um atendente dará continuidade por aqui.',
        true,true
      ),
      (
        'HUMANO_INDISPONIVEL',
        '/humano-indisponivel',
        'Atendimento humano indisponível',
        ARRAY[]::TEXT[],
        'Olá! Recebemos sua mensagem.\nNo momento nosso atendimento humano está indisponível. Sua mensagem ficou registrada e nossa equipe dará continuidade assim que o atendimento estiver disponível.\nFábrica dos Coletes',
        true,true
      ),
      (
        'FALLBACK',
        '/fallback',
        'Resposta de segurança da automação',
        ARRAY[]::TEXT[],
        'Olá! Recebi sua mensagem. Para começar seu atendimento, me informe seu nome e a quantidade de coletes que você precisa.',
        true,true
      ),
      (
        'MULTIPLOS_PEDIDOS',
        '/multiplos-pedidos',
        'Escolha do pedido para vincular arquivo',
        ARRAY[]::TEXT[],
        'Você tem mais de um pedido ativo. A qual deles este arquivo pertence?\n\n{lista_pedidos}\n\nResponda com o número da opção ou com o número do pedido.',
        true,true
      ),
      (
        'SEM_PEDIDO_ATIVO',
        '/sem-pedido-ativo',
        'Nenhum pedido ativo encontrado',
        ARRAY[]::TEXT[],
        'Não encontrei um pedido ativo para vincular este arquivo. Vou deixar registrado para a equipe conferir.',
        true,true
      )
    ON CONFLICT (codigo) DO NOTHING;

    UPDATE whatsapp_respostas_automaticas
       SET nome='Boas-vindas',
           gatilhos=ARRAY['oi','olá','ola','bom dia','boa tarde','boa noite','quero atendimento','preciso de ajuda'],
           texto='Olá{saudacao_nome}! 👋 Seja bem-vindo(a) à Fábrica dos Coletes. Como posso te ajudar?',
           atualizado_em=now()
     WHERE codigo='BOAS_VINDAS';

    UPDATE whatsapp_respostas_automaticas
       SET texto='Perfeito! Seu orçamento foi iniciado com o número **#{numero_orcamento}**. Vou te fazer as perguntas necessárias para definir corretamente os itens.',
           atualizado_em=now()
     WHERE codigo='ORCAMENTO_INICIADO';

    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    VALUES
      (
        'CADASTRO_CLIENTE',
        '/cadastro-cliente',
        'Cadastro inicial do cliente',
        ARRAY[]::TEXT[],
        'Perfeito! Para seguirmos com seu atendimento e prepararmos seu orçamento, por gentileza, me informe:\n\nNome:\nSobrenome:',
        true,true
      ),
      (
        'EQUIPE_EMPRESA',
        '/equipe-empresa',
        'Nome do time, baba ou empresa',
        ARRAY[]::TEXT[],
        'Para identificarmos melhor seu atendimento, qual é o nome do seu time, baba ou empresa?',
        true,true
      )
    ON CONFLICT (codigo) DO NOTHING;

    UPDATE whatsapp_respostas_automaticas
       SET texto='Olá! Recebi sua mensagem. Posso te ajudar com orçamento de materiais esportivos. Escolha uma opção:\n\n1. Camisas\n2. Coletes\n3. Shorts\n4. Abadás\n5. Outros produtos\n6. Reposição',
           atualizado_em=now()
     WHERE codigo='FALLBACK';

    -- Respostas rápidas históricas do WhatsApp Business da empresa.
    -- São MANUAIS por padrão: ficam disponíveis ao vendedor, mas nunca
    -- disparam sozinhas por gatilho.
    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    VALUES
      (
        'RAPIDA_CADASTRO',
        '/cadastro',
        'Cadastro para gerar pedido',
        ARRAY[]::TEXT[],
        'Para dar continuidade ao seu pedido, preciso que preencha todas as informações abaixo:\n\n*Nome da equipe / time / baba:*\n*Instagram da equipe:*\n*Nome do responsável:*\n*CPF:*\n\nTodas as informações são necessárias para concluir o cadastro e seguir com a geração do seu pedido. Pode enviar os dados por aqui mesmo.',
        false,true
      ),
      (
        'RAPIDA_UBER',
        '/uber',
        'Endereço para Uber / retirada',
        ARRAY[]::TEXT[],
        'ESTRADA DA PACIÊNCIA 2004, CAJAZEIRAS 8\nReferência, próximo ao final de linha de Cajazeiras 8, ficamos na principal',
        false,true
      ),
      (
        'RAPIDA_SIMULADOR',
        '/simulador',
        'Simulador de Uniformes',
        ARRAY[]::TEXT[],
        '🎨 *Conheça nosso Simulador de Uniformes*\n\nNo nosso simulador você pode criar uma prévia do seu uniforme antes mesmo de falar com nossa equipe.\n\nVocê consegue escolher o modelo, cores, gola, manga, nome, número, posição do escudo, patrocinadores e até adicionar suas próprias imagens.\n\nÉ uma forma prática de mostrar exatamente como você imagina seu material e facilitar a criação do layout final pela nossa equipe.\n\n*Acesse o simulador aqui:*\nAbrir Simulador da Fábrica dos Coletes:\nhttps://www.fabricadoscoletes.com.br/simulador/\n\nDepois de montar, pode salvar a simulação e enviar para a gente pelo WhatsApp.',
        false,true
      ),      (
        'RAPIDA_ENDERECO',
        '/endereco',
        'Endereço da Fábrica dos Coletes',
        ARRAY[]::TEXT[],
        '📍 *Fábrica dos Coletes*\nEstrada da Paciência, 55 - Cajazeiras VIII\nSalvador - BA\nCEP 41338-700\n\nAbrir localização no Google Maps:\nhttps://share.google/lMVl4as7Ti5MgI4fz',
        false,true
      ),

      (
        'RAPIDA_AVALIACAO',
        '/atalho',
        'Solicitar avaliação',
        ARRAY[]::TEXT[],
        'Seu feedback é importante para a Fábrica dos Coletes. Poste uma avaliação no nosso perfil.',
        false,true
      ),
      (
        'RAPIDA_BOMDIA',
        '/bomdia',
        'Saudação - Bom dia',
        ARRAY[]::TEXT[],
        'Bom dia! Bem-vindo à Fábrica dos Coletes 😊🤝',
        false,true
      ),
      (
        'RAPIDA_MEUNOME',
        '/meunome',
        'Apresentação da atendente',
        ARRAY[]::TEXT[],
        'Me chamo Tainá, como posso te auxiliar hoje?',
        false,true
      ),
      (
        'RAPIDA_BOATARDE',
        '/boatarde',
        'Saudação - Boa tarde',
        ARRAY[]::TEXT[],
        'Boa tarde! Bem-vindo à Fábrica dos Coletes 😊🤝',
        false,true
      ),
      (
        'RAPIDA_BOANOITE',
        '/boanoite',
        'Saudação - Boa noite',
        ARRAY[]::TEXT[],
        'Boa noite! Bem-vindo à Fábrica dos Coletes 😊🤝',
        false,true
      ),
      (
        'RAPIDA_PRAZO',
        '/prazo',
        'Prazo padrão',
        ARRAY[]::TEXT[],
        'Prazo de entrega é 8 dias úteis, ficando pronto antes entraremos em contato.',
        false,true
      ),
      (
        'RAPIDA_MATERIAL_LOJA',
        '/materialloja',
        'Material disponível na loja',
        ARRAY[]::TEXT[],
        'Olá! 😊 Seu material já está pronto e disponível para retirada na Fábrica dos Coletes.\n\nPara organizarmos seu atendimento, a retirada é realizada mediante agendamento.\n\n**Horários disponíveis para retirada:**\nSegunda a sexta-feira, das **8h30 às 12h** e das **14h às 17h**.\n\nPor favor, me informe o **dia e horário de sua preferência** para realizarmos o agendamento.\n\n📍 **Local:** Estrada da Paciência, 55 - Cajazeiras VIII - Salvador/BA.',
        false,true
      ),
      (
        'RAPIDA_OBRIGADO',
        '/obrigado',
        'Pós-venda / agradecimento',
        ARRAY[]::TEXT[],
        'Parabéns pela sua compra!\nFoi um excelente investimento.\nIndique aos amigos nossos materiais.\n\nSiga nosso Instagram @fabricadoscoletes\n\nLembramos que reposição não tem quantidade mínima.',
        false,true
      ),
      (
        'RAPIDA_LAYOUT_APRO',
        '/layoutapro',
        'Como funciona layout e produção',
        ARRAY[]::TEXT[],
        'Para iniciarmos a criação do seu layout, precisamos que você envie todos os dados necessários para gerar o pedido.\n\nApós a geração do pedido, você receberá as informações para conferência. Estando tudo correto, será liberado o pagamento da entrada.\n\nCom a confirmação do pagamento, iniciaremos a criação do layout para sua aprovação.\n\nApós a aprovação do layout, o material será liberado para produção.\n\nAssim que o pedido estiver pronto, entraremos em contato para agendar a retirada. Nesse momento, será realizado o pagamento do valor restante.',
        false,true
      ),
      (
        'RAPIDA_REPOSICAO',
        '/reposicao',
        'Reposição - encaminhar para humano',
        ARRAY[]::TEXT[],
        'Olá! 😊 Trabalhamos com reposição de peças, inclusive de 1 unidade para materiais já produzidos pela Fábrica dos Coletes.\n\nPara localizar o padrão correto, vou encaminhar seu atendimento para um vendedor verificar o pedido anterior e dar continuidade por aqui.\n\nSe puder, já me informe o nome do time/baba e qual peça deseja repor.',
        false,true
      )
    ON CONFLICT (codigo) DO UPDATE SET
      comando=EXCLUDED.comando,
      nome=EXCLUDED.nome,
      gatilhos=EXCLUDED.gatilhos,
      texto=EXCLUDED.texto,
      automatico=false,
      ativo=true,
      atualizado_em=now();

    -- Seed de /retirada apenas para bancos novos. Nunca sobrescrever edição,
    -- status manual/automático ou gatilhos já salvos pelo usuário.
    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    VALUES (
      'RETIRADA',
      '/retirada',
      'Endereço e informações para retirada',
      ARRAY[]::TEXT[],
      '📍 **Local para retirada:**\nFábrica dos Coletes\n**Estrada da Paciência, 55 - Loja Térreo**\nCajazeiras VIII - Salvador/BA\nCEP 41.338-700\n\n🗺️ **Localização no Google Maps:**\nhttps://maps.app.goo.gl/9SoeepsuZmkAYBzF7\n\n**Horários disponíveis para retirada:**\nSegunda a sexta-feira, das **8h30 às 12h** e das **14h às 17h**.\n\nA retirada é realizada mediante **agendamento prévio**.\n\nAntes de se deslocar, aguarde nossa confirmação do dia e horário.',
      false,
      true
    )
    ON CONFLICT (codigo) DO NOTHING;

    UPDATE whatsapp_respostas_automaticas
       SET comando='/materialloja',
           nome='Material disponível na loja',
           gatilhos=ARRAY[]::TEXT[],
           texto='Olá! 😊 Seu material já está pronto e disponível para retirada na Fábrica dos Coletes.\n\nPara organizarmos seu atendimento, a retirada é realizada mediante agendamento.\n\n**Horários disponíveis para retirada:**\nSegunda a sexta-feira, das **8h30 às 12h** e das **14h às 17h**.\n\nPor favor, me informe o **dia e horário de sua preferência** para realizarmos o agendamento.\n\n📍 **Local:** Estrada da Paciência, 55 - Cajazeiras VIII - Salvador/BA.',
           automatico=false,
           ativo=true,
           atualizado_em=now()
     WHERE codigo='RAPIDA_MATERIAL_LOJA';

    DELETE FROM whatsapp_respostas_automaticas
     WHERE codigo IN ('ARQUIVO_NAO_ARMAZENADO','PEDIDO_VINCULADO','PEDIDO_NAO_IDENTIFICADO','FALLBACK');

    DELETE FROM whatsapp_respostas_automaticas r
     USING whatsapp_respostas_excluidas e
     WHERE r.codigo=e.codigo;

    -- Restauração expressamente aprovada de /retirada: preservar o comando e
    -- assegurar Manual + Ativo, sem habilitar respostas automáticas.
    DELETE FROM whatsapp_respostas_excluidas WHERE codigo='RETIRADA';

    UPDATE whatsapp_respostas_automaticas
       SET texto='📍 **Local para retirada:**\n\n**Fábrica dos Coletes**\nEstrada da Paciência, 55 – Loja Térreo\nCajazeiras VIII – Salvador/BA\nCEP 41.338-700\n\n🗺️ **Localização no Google Maps:**\nhttps://maps.app.goo.gl/9SoeepsuZmkAYBzF7\n\n🕒 **Horários disponíveis para retirada:**\nSegunda a sexta-feira: **8h30 às 12h e 14h às 17h.**\n\n📅 A retirada é realizada mediante **agendamento prévio**.\n\n⚠️ Antes de se deslocar, aguarde nossa confirmação do dia e horário.',
           automatico=false,
           ativo=true,
           atualizado_em=now()
     WHERE lower(comando)='/retirada';

    INSERT INTO whatsapp_respostas_automaticas
      (codigo,comando,nome,gatilhos,texto,automatico,ativo)
    SELECT
      'RETIRADA','/retirada','Endereço e informações para retirada',
      ARRAY[]::TEXT[],
      '📍 **Local para retirada:**\n\n**Fábrica dos Coletes**\nEstrada da Paciência, 55 – Loja Térreo\nCajazeiras VIII – Salvador/BA\nCEP 41.338-700\n\n🗺️ **Localização no Google Maps:**\nhttps://maps.app.goo.gl/9SoeepsuZmkAYBzF7\n\n🕒 **Horários disponíveis para retirada:**\nSegunda a sexta-feira: **8h30 às 12h e 14h às 17h.**\n\n📅 A retirada é realizada mediante **agendamento prévio**.\n\n⚠️ Antes de se deslocar, aguarde nossa confirmação do dia e horário.',
      false,true
    WHERE NOT EXISTS (SELECT 1 FROM whatsapp_respostas_automaticas WHERE lower(comando)='/retirada')
    ON CONFLICT (codigo) DO NOTHING;


    CREATE TABLE IF NOT EXISTS whatsapp_arquivos_classificados (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversa_id UUID REFERENCES whatsapp_threads(id) ON DELETE SET NULL,
      mensagem_id UUID REFERENCES whatsapp_thread_mensagens(id) ON DELETE SET NULL,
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

    ALTER TABLE whatsapp_arquivos_classificados
      DROP CONSTRAINT IF EXISTS whatsapp_arquivos_classificados_conversa_id_fkey;
    ALTER TABLE whatsapp_arquivos_classificados
      DROP CONSTRAINT IF EXISTS whatsapp_arquivos_classificados_mensagem_id_fkey;

    UPDATE whatsapp_arquivos_classificados a
       SET conversa_id=NULL
     WHERE conversa_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM whatsapp_threads t WHERE t.id=a.conversa_id);

    UPDATE whatsapp_arquivos_classificados a
       SET mensagem_id=NULL
     WHERE mensagem_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM whatsapp_thread_mensagens m WHERE m.id=a.mensagem_id);

    ALTER TABLE whatsapp_arquivos_classificados
      DROP CONSTRAINT IF EXISTS whatsapp_arquivos_classificados_thread_id_fkey;
    ALTER TABLE whatsapp_arquivos_classificados
      DROP CONSTRAINT IF EXISTS whatsapp_arquivos_classificados_thread_message_id_fkey;

    ALTER TABLE whatsapp_arquivos_classificados
      ADD CONSTRAINT whatsapp_arquivos_classificados_thread_id_fkey
      FOREIGN KEY (conversa_id) REFERENCES whatsapp_threads(id) ON DELETE SET NULL;

    ALTER TABLE whatsapp_arquivos_classificados
      ADD CONSTRAINT whatsapp_arquivos_classificados_thread_message_id_fkey
      FOREIGN KEY (mensagem_id) REFERENCES whatsapp_thread_mensagens(id) ON DELETE SET NULL;

    DO $legacy$ BEGIN
    IF to_regclass('public.conversas') IS NOT NULL THEN
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS modo_atendimento TEXT NOT NULL DEFAULT 'IA';
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS resumo_ia TEXT;
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS dados_coletados JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS aguardando_humano BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE conversas ADD COLUMN IF NOT EXISTS atualizado_ia_em TIMESTAMPTZ;

    END IF;
    END $legacy$;

    DO $files$ BEGIN
    IF to_regclass('public.processo_arquivos') IS NOT NULL THEN
    ALTER TABLE processo_arquivos ADD COLUMN IF NOT EXISTS categoria TEXT;
    ALTER TABLE processo_arquivos ADD COLUMN IF NOT EXISTS origem TEXT DEFAULT 'MANUAL';
    IF to_regclass('public.mensagens') IS NOT NULL THEN
    ALTER TABLE processo_arquivos ADD COLUMN IF NOT EXISTS mensagem_id UUID REFERENCES mensagens(id) ON DELETE SET NULL;
    ELSE
    ALTER TABLE processo_arquivos ADD COLUMN IF NOT EXISTS mensagem_id UUID;
    END IF;
    END IF;
    END $files$;
  `);

  ready=true;
}
