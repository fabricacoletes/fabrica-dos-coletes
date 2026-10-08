import bcrypt from "bcryptjs";
import { db } from "@/lib/db";

// Somente no projeto isolado; não lê nem importa qualquer dado da produção.
export async function iniciarHomologacao(){
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM")throw Error("HOMOLOGACAO_NAO_AUTORIZADA");
 await db.query(`
 CREATE TABLE IF NOT EXISTS vendedores(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),usuario text NOT NULL UNIQUE,nome text NOT NULL,
  senha_hash text NOT NULL,ativo boolean NOT NULL DEFAULT true,
  telefone text,whatsapp text,email text,foto_url text,
  criado_em timestamptz NOT NULL DEFAULT now(),atualizado_em timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS clientes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome text NOT NULL,
  equipe_empresa text,telefone text,whatsapp text,email text,cpf_cnpj text,
  cep text,logradouro text,numero text,complemento text,bairro text,cidade text,uf text,
  foto_url text,ativo boolean NOT NULL DEFAULT true,vendedor_padrao_id uuid REFERENCES vendedores(id),
  criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS tipo_pessoa text DEFAULT 'PF';
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS recebe_campanhas boolean DEFAULT false;
 CREATE TABLE IF NOT EXISTS produtos(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),codigo text NOT NULL UNIQUE,nome text NOT NULL,
  preco numeric(12,2) NOT NULL,tamanho text,unidade text NOT NULL DEFAULT 'UND',
  ativo boolean NOT NULL DEFAULT true,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS produto_automacoes(
  produto_id uuid PRIMARY KEY REFERENCES produtos(id),categoria text,tipo_coleta text,
  personalizacao text,reaproveita_lista boolean DEFAULT false,adicional_xg_xgg boolean DEFAULT false,
  uso_interno boolean NOT NULL DEFAULT false,ativo boolean NOT NULL DEFAULT true);
 CREATE SEQUENCE IF NOT EXISTS homologacao_numero_processo START WITH 9000;
 CREATE TABLE IF NOT EXISTS processos(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),numero bigint UNIQUE,
  fase text NOT NULL DEFAULT 'ORCAMENTO',cliente_id uuid REFERENCES clientes(id),
  vendedor_id uuid REFERENCES vendedores(id),equipe_empresa text,origem text,
  prazo_dias_uteis integer,status text DEFAULT 'EM_ABERTO',
  observacoes text,valor_total numeric(12,2) DEFAULT 0,desconto_total numeric(12,2) DEFAULT 0,
  reposicao boolean DEFAULT false,ativo boolean DEFAULT true,
  status_financeiro text,forma_pagamento text,parcelas_cartao integer,
  data_prevista_entrega timestamptz,data_criacao timestamptz DEFAULT now(),
  data_fechamento timestamptz,atualizado_em timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS processo_itens(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
  produto_id uuid REFERENCES produtos(id),descricao text NOT NULL,
  quantidade numeric NOT NULL,valor_unitario numeric(12,2),desconto numeric(12,2) DEFAULT 0,
  subtotal numeric(12,2) DEFAULT 0);
 CREATE OR REPLACE FUNCTION homologacao_numerar_processo() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN IF NEW.numero IS NULL THEN NEW.numero:=nextval('homologacao_numero_processo');END IF;RETURN NEW;END $$;
 DROP TRIGGER IF EXISTS homologacao_processo_numero ON processos;
 CREATE TRIGGER homologacao_processo_numero BEFORE INSERT ON processos
 FOR EACH ROW EXECUTE FUNCTION homologacao_numerar_processo();
 CREATE TABLE IF NOT EXISTS whatsapp_configuracao(
  id integer PRIMARY KEY DEFAULT 1 CHECK(id=1),
  numero text DEFAULT '+55 00 00000-0000',ia_24h boolean NOT NULL DEFAULT false,
  automacao_ativa boolean NOT NULL DEFAULT false,
  comandos_ativos boolean NOT NULL DEFAULT false,mensagens_automaticas_ativas boolean NOT NULL DEFAULT false,
  fluxo_ia_ativo boolean NOT NULL DEFAULT false,followups_ativos boolean NOT NULL DEFAULT false,
  followups_config jsonb NOT NULL DEFAULT '[]'::jsonb,
  followups_inicializados boolean NOT NULL DEFAULT true,arquitetura_ia_v2_inicializada boolean NOT NULL DEFAULT true,
  humano_seg_sex_inicio time DEFAULT '08:00',humano_seg_sex_fim time DEFAULT '18:00',
  humano_sab_inicio time DEFAULT '08:00',humano_sab_fim time DEFAULT '14:00',
  humano_domingo boolean DEFAULT false,timezone text DEFAULT 'America/Bahia',
  provedor text DEFAULT 'META_CLOUD_API',conectado boolean DEFAULT false,
  phone_number_id text,waba_id text,pix_chave text,pix_titular text,pix_cnpj text,pix_banco text,
  atualizado_por uuid REFERENCES vendedores(id),atualizado_em timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS whatsapp_threads(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),wa_id text NOT NULL UNIQUE,phone_number_id text,
  nome text,cliente_id uuid REFERENCES clientes(id),processo_id uuid REFERENCES processos(id),
  modo_atendimento text NOT NULL DEFAULT 'IA',status_atendimento text DEFAULT 'ABERTO',
  aguardando_humano boolean DEFAULT false,motivo_humano text,erro_ia text,
  resumo_ia text,dados_coletados jsonb NOT NULL DEFAULT '{}'::jsonb,
  ultima_mensagem text,ultima_mensagem_em timestamptz,nao_lidas integer DEFAULT 0,
  ativo boolean DEFAULT true,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS whatsapp_thread_mensagens(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),thread_id uuid NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
  meta_message_id text UNIQUE,direcao text NOT NULL,tipo text DEFAULT 'TEXT',texto text,
  media_id text,media_path text,mime_type text,nome_arquivo text,status text,
  enviado_por uuid REFERENCES vendedores(id),enviado_por_nome text,raw_json jsonb,
  criado_em timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS whatsapp_etiquetas(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome text UNIQUE NOT NULL,cor text DEFAULT '#64748B',
  ativo boolean DEFAULT true,criado_em timestamptz DEFAULT now());
 CREATE TABLE IF NOT EXISTS whatsapp_thread_etiquetas(
  thread_id uuid NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
  etiqueta_id uuid NOT NULL REFERENCES whatsapp_etiquetas(id) ON DELETE CASCADE,
  criado_em timestamptz DEFAULT now(),PRIMARY KEY(thread_id,etiqueta_id));
 CREATE TABLE IF NOT EXISTS whatsapp_followup_envios(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),thread_id uuid NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
  followup_id text NOT NULL,base_message_id uuid NOT NULL REFERENCES whatsapp_thread_mensagens(id) ON DELETE CASCADE,
  mensagem_id uuid REFERENCES whatsapp_thread_mensagens(id) ON DELETE SET NULL,
  enviado_em timestamptz DEFAULT now(),UNIQUE(thread_id,followup_id,base_message_id));
 CREATE TABLE IF NOT EXISTS empresa_configuracao(
  id integer PRIMARY KEY DEFAULT 1 CHECK(id=1),
  nome_fantasia text,razao_social text,cnpj text,logradouro text,numero text,
  complemento text,bairro text,cidade text,uf text,cep text,telefone text,email text,whatsapp text);
 INSERT INTO whatsapp_configuracao(id,automacao_ativa,ia_24h,fluxo_ia_ativo,followups_ativos)
  VALUES(1,false,false,false,false) ON CONFLICT(id) DO NOTHING;
 UPDATE whatsapp_configuracao SET automacao_ativa=false,ia_24h=false,
  comandos_ativos=false,mensagens_automaticas_ativas=false,fluxo_ia_ativo=false,
  followups_ativos=false,conectado=false,phone_number_id=NULL,waba_id=NULL;
 INSERT INTO empresa_configuracao(id,nome_fantasia)
 VALUES(1,'FÁBRICA DOS COLETES — HOMOLOGAÇÃO') ON CONFLICT(id) DO NOTHING;
 INSERT INTO produtos(codigo,nome,preco,tamanho,unidade)
 VALUES
  ('TEST-9001','CAMISA MANGA CURTA ÚNICA FACE — TESTE',60,'P AO GG','UND'),
  ('TEST-9002','CAMISA MANGA CURTA DUPLA FACE — TESTE',90,'P AO GG','UND'),
  ('TEST-9003','ABADÁ — TESTE',25,'P AO GG','UND')
 ON CONFLICT(codigo) DO NOTHING;
 `);
 const usuario=String(process.env.HOMOLOGACAO_ADMIN_USER||"").trim();
 const senha=String(process.env.HOMOLOGACAO_ADMIN_PASSWORD||"");
 if(!usuario||!senha)throw Error("CREDENCIAIS_DE_HOMOLOGACAO_NAO_CONFIGURADAS");
 const existe=await db.query("SELECT id FROM vendedores WHERE usuario=$1",[usuario]);
 if(!existe.rowCount){
  const hash=await bcrypt.hash(senha,12);
  await db.query("INSERT INTO vendedores(usuario,nome,senha_hash,ativo) VALUES($1,$2,$3,true)",[usuario,"Operador Homologação",hash]);
 }
}
