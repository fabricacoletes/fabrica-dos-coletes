import {db} from "@/lib/db";

let pending:Promise<unknown>|null=null;
// Called only after the inbox tables exist. Failed initialization can be retried.
export async function ensureWhatsappPreservationSchema(){
 if(!pending)pending=db.query(`
  SELECT pg_advisory_xact_lock(19051112);
  CREATE TABLE IF NOT EXISTS whatsapp_message_versions (
   id bigserial PRIMARY KEY,message_id uuid NOT NULL REFERENCES whatsapp_thread_mensagens(id) ON DELETE CASCADE,
   texto text,tipo text NOT NULL,autor_id uuid,origem text NOT NULL,criado_em timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS whatsapp_versions_message_idx ON whatsapp_message_versions(message_id,id);
  CREATE TABLE IF NOT EXISTS whatsapp_media_preservation (
   message_id uuid PRIMARY KEY REFERENCES whatsapp_thread_mensagens(id) ON DELETE CASCADE,
   estado text NOT NULL DEFAULT 'PENDENTE',tentativas int NOT NULL DEFAULT 0,
   proxima_tentativa timestamptz NOT NULL DEFAULT now(),erro text,bytes bigint,sha256 text,
   verificado_em timestamptz,atualizado_em timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS whatsapp_preservation_pending_idx ON whatsapp_media_preservation(proxima_tentativa) WHERE estado<>'SALVO';
  CREATE OR REPLACE FUNCTION whatsapp_preserve_message_changes() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN
   IF TG_OP='UPDATE' THEN
    IF OLD.texto IS DISTINCT FROM NEW.texto OR OLD.tipo IS DISTINCT FROM NEW.tipo THEN
     IF NOT EXISTS(SELECT 1 FROM whatsapp_message_versions WHERE message_id=OLD.id) THEN
      INSERT INTO whatsapp_message_versions(message_id,texto,tipo,origem,criado_em)
      VALUES(OLD.id,COALESCE(OLD.texto_original,OLD.texto),OLD.tipo,'ORIGINAL',OLD.criado_em);
      IF OLD.texto_original IS NOT NULL AND OLD.texto_original IS DISTINCT FROM OLD.texto THEN
       INSERT INTO whatsapp_message_versions(message_id,texto,tipo,autor_id,origem,criado_em)
       VALUES(OLD.id,OLD.texto,OLD.tipo,OLD.editado_por,'EDICAO_ANTERIOR',COALESCE(OLD.editado_em,OLD.criado_em));
      END IF;
     END IF;
     INSERT INTO whatsapp_message_versions(message_id,texto,tipo,autor_id,origem)
     VALUES(NEW.id,NEW.texto,NEW.tipo,
      CASE WHEN NEW.raw_json->>'origem'='WHATSAPP_BUSINESS_APP' THEN NULL ELSE NEW.editado_por END,
      CASE WHEN NEW.raw_json->>'origem'='WHATSAPP_BUSINESS_APP' THEN 'WHATSAPP' ELSE 'SISTEMA' END);
     NEW.texto_original=COALESCE(OLD.texto_original,OLD.texto);
     NEW.editado_em=now();
    END IF;
   END IF;
   RETURN NEW;
  END $fn$;
  DO $body$ BEGIN
   IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='whatsapp_preserve_edits') THEN
    CREATE TRIGGER whatsapp_preserve_edits BEFORE UPDATE ON whatsapp_thread_mensagens FOR EACH ROW EXECUTE FUNCTION whatsapp_preserve_message_changes();
   END IF;
  END $body$;
 `).catch(e=>{pending=null;throw e;});
 await pending;
}
