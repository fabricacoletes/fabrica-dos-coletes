import {db} from "@/lib/db";
import type {EstadoFluxo} from "@/lib/whatsapp-flow-execution-plan";

// O estado experimental é isolado: não altera whatsapp_threads ou mensagens.
export async function garantirEstadoFluxo(){
 await db.query(`CREATE TABLE IF NOT EXISTS whatsapp_fluxo_estados_experimentais(
  thread_id UUID PRIMARY KEY REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
  bloco_atual TEXT, aguardando_cliente BOOLEAN NOT NULL DEFAULT false,
  versao_publicada_em TIMESTAMPTZ, atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
 )`);
}
export async function lerEstadoFluxo(threadId:string):Promise<EstadoFluxo>{
 await garantirEstadoFluxo();
 const r=await db.query("SELECT bloco_atual,aguardando_cliente,atualizado_em,versao_publicada_em FROM whatsapp_fluxo_estados_experimentais WHERE thread_id=$1",[threadId]);
 return r.rows[0]||{};
}
export async function salvarEstadoFluxoExperimental(args:{
 threadId:string;estado:EstadoFluxo;publicadoEm:string|null;esperadoEm?:string|null;
}){
 await garantirEstadoFluxo();
 // UPSERT apenas no estado experimental; impede atualização silenciosa por outra execução.
 const r=await db.query(`INSERT INTO whatsapp_fluxo_estados_experimentais
 (thread_id,bloco_atual,aguardando_cliente,versao_publicada_em)
 VALUES($1,$2,$3,$4::timestamptz)
 ON CONFLICT(thread_id) DO UPDATE SET
 bloco_atual=EXCLUDED.bloco_atual,aguardando_cliente=EXCLUDED.aguardando_cliente,
 versao_publicada_em=EXCLUDED.versao_publicada_em,atualizado_em=now()
 WHERE $5::timestamptz IS NULL OR date_trunc('milliseconds',whatsapp_fluxo_estados_experimentais.atualizado_em)=date_trunc('milliseconds',$5::timestamptz)
 RETURNING thread_id`,[
 args.threadId,args.estado.bloco_atual||null,Boolean(args.estado.aguardando_cliente),
 args.publicadoEm,args.esperadoEm||null
 ]);
 return r.rowCount===1;
}

 // Reserva idempotente por mensagem recebida, isolada do atendimento produtivo.
 // Uma reserva permanece mesmo após falha de rede: revisão humana antes de novo envio.
export async function reservarExecucaoFluxoExperimental(threadId:string,mensagemId:string){
 await db.query(`CREATE TABLE IF NOT EXISTS whatsapp_fluxo_execucoes_experimentais(
  mensagem_id TEXT PRIMARY KEY, thread_id UUID NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'RESERVADA', bloco_id TEXT, meta_message_id TEXT,
  erro TEXT, criado_em TIMESTAMPTZ NOT NULL DEFAULT now(), atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
 )`);
 const r=await db.query(`INSERT INTO whatsapp_fluxo_execucoes_experimentais(mensagem_id,thread_id)
 VALUES ($1,$2) ON CONFLICT (mensagem_id) DO NOTHING RETURNING mensagem_id`,[mensagemId,threadId]);
 return r.rowCount===1;
}
export async function concluirExecucaoFluxoExperimental(mensagemId:string,blocoId:string,metaMessageId:string){
 await db.query(`UPDATE whatsapp_fluxo_execucoes_experimentais
 SET status='ENVIADA',bloco_id=$2,meta_message_id=$3,atualizado_em=now()
 WHERE mensagem_id=$1`,[mensagemId,blocoId,metaMessageId]);
}
export async function falharExecucaoFluxoExperimental(mensagemId:string,erro:string){
 await db.query(`UPDATE whatsapp_fluxo_execucoes_experimentais
 SET status='REVISAR',erro=$2,atualizado_em=now()
 WHERE mensagem_id=$1 AND status='RESERVADA'`,[mensagemId,erro.slice(0,500)]);
}

/** Impede retomada automática de estado produzido por outra versão do publicado. */
export function estadoCompativelComPublicado(estado:EstadoFluxo & {versao_publicada_em?:string|Date|null},publicadoEm:string|null){
 if(!estado.bloco_atual)return true;
 if(!estado.versao_publicada_em||!publicadoEm)return false;
 const registrado=new Date(estado.versao_publicada_em).getTime();
 const vigente=new Date(publicadoEm).getTime();
 return Number.isFinite(registrado)&&Number.isFinite(vigente)&&registrado===vigente;
}
