import {db} from "@/lib/db";
let ready:Promise<unknown>|null=null;
export async function ensureSupportSchema(){
 if(!ready)ready=db.query(`
 CREATE TABLE IF NOT EXISTS suporte_chamados(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),numero bigserial UNIQUE,solicitacao_id uuid NOT NULL,autor_id uuid NOT NULL REFERENCES vendedores(id),autor_nome text NOT NULL,
 pagina text NOT NULL,titulo text NOT NULL,status text NOT NULL DEFAULT 'RECEBIDO',tipo text,risco text,versao integer NOT NULL DEFAULT 1,
 resumo text,prompt_tecnico text,analise_token uuid,analise_em timestamptz,analise_erro text,
 lease_token uuid,lease_ate timestamptz,tentativas integer NOT NULL DEFAULT 0,evidencias jsonb,
 criado_em timestamptz NOT NULL DEFAULT now(),atualizado_em timestamptz NOT NULL DEFAULT now(),UNIQUE(autor_id,solicitacao_id));
 CREATE INDEX IF NOT EXISTS suporte_autor_idx ON suporte_chamados(autor_id,atualizado_em DESC);
 CREATE INDEX IF NOT EXISTS suporte_fila_idx ON suporte_chamados(status,criado_em);
 CREATE TABLE IF NOT EXISTS suporte_mensagens(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),chamado_id uuid NOT NULL REFERENCES suporte_chamados(id),autor_tipo text NOT NULL,
 autor_nome text NOT NULL,texto text NOT NULL,solicitacao_id uuid NOT NULL,criado_em timestamptz NOT NULL DEFAULT now(),UNIQUE(chamado_id,solicitacao_id));
 CREATE TABLE IF NOT EXISTS suporte_anexos(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),chamado_id uuid NOT NULL REFERENCES suporte_chamados(id),mensagem_id uuid NOT NULL REFERENCES suporte_mensagens(id),
 nome text NOT NULL,mime text NOT NULL,caminho text NOT NULL,bytes integer NOT NULL,criado_em timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS suporte_executor_estado(id integer PRIMARY KEY CHECK(id=1),ultimo_contato timestamptz);
 `).catch(e=>{ready=null;throw e});
 await ready;
}
export function operadorSuporte(session:{userId:string;usuario:string}){
 const users=(process.env.FDC_SUPPORT_OPERATORS||"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean);
 return users.includes(session.userId.toLowerCase())||users.includes(session.usuario.toLowerCase());
}
export function executorSuporteConfigurado(){return Boolean(process.env.FDC_SUPPORT_WORKER_TOKEN&&process.env.FDC_SUPPORT_WORKER_TOKEN.length>=32);}

