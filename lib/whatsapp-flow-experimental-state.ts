import {db} from "@/lib/db";
import type {EstadoFluxo} from "@/lib/whatsapp-flow-execution-plan";

// O estado experimental é isolado: não altera whatsapp_threads ou mensagens.
export async function garantirEstadoFluxo(){
 await db.query(`CREATE TABLE IF NOT EXISTS whatsapp_fluxo_estados_experimentais(
  thread_id UUID PRIMARY KEY REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
  bloco_atual TEXT, aguardando_cliente BOOLEAN NOT NULL DEFAULT false,
  versao_publicada_em TIMESTAMPTZ, atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
 )`);
 await db.query("ALTER TABLE whatsapp_fluxo_estados_experimentais ADD COLUMN IF NOT EXISTS reiniciado_em TIMESTAMPTZ");
}
export async function lerEstadoFluxo(threadId:string):Promise<EstadoFluxo>{
 await garantirEstadoFluxo();
 const r=await db.query("SELECT bloco_atual,aguardando_cliente,atualizado_em,reiniciado_em,versao_publicada_em FROM whatsapp_fluxo_estados_experimentais WHERE thread_id=$1",[threadId]);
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

/** Reinicia somente a memória automática e o cursor; preserva mensagens, cliente e processo. */
export async function reiniciarContextoIa(threadId:string){
 await garantirEstadoFluxo();
 const c=await db.connect();
 try{
  await c.query("BEGIN");
  const lock=await c.query("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS ok",["fluxo-publicado:"+threadId]);
  if(!lock.rows[0]?.ok)throw Error("A IA está processando esta conversa. Aguarde terminar antes de reiniciar.");
  const t=await c.query("SELECT id,processo_id,modo_atendimento FROM whatsapp_threads WHERE id=$1 AND ativo=true FOR UPDATE",[threadId]);
  if(!t.rowCount)throw Error("Conversa não encontrada.");
  const r=await c.query("SELECT publicado,publicado_em FROM whatsapp_fluxos WHERE id=1 FOR SHARE");
  const fluxo=r.rows[0]?.publicado,versao=r.rows[0]?.publicado_em;
  if(!Array.isArray(fluxo?.nodes)||!Array.isArray(fluxo?.edges)||!versao)throw Error("Fluxo publicado indisponível.");
  const inicios=fluxo.nodes.filter((n:any)=>n.type==="start");
  if(inicios.length!==1)throw Error("O início publicado não é único.");
  let atual=inicios[0];
  const vistos=new Set<string>();
  while(atual?.type==="start"){
   if(vistos.has(atual.id))throw Error("Início publicado contém ciclo.");
   vistos.add(atual.id);
   const saidas=fluxo.edges.filter((e:any)=>e.from===atual.id);
   if(saidas.length!==1||(saidas[0].sourceHandle&&saidas[0].sourceHandle!=="__default")||(saidas[0].label&&saidas[0].label!=="__default"))throw Error("Início publicado sem conexão única.");
   atual=fluxo.nodes.find((n:any)=>n.id===saidas[0].to);
  }
  if(atual?.type!=="customer")throw Error("Início publicado precisa aguardar a mensagem do cliente.");
  await c.query("UPDATE whatsapp_threads SET dados_coletados='{}'::jsonb,resumo_ia=NULL,erro_ia=NULL,atualizado_em=now() WHERE id=$1",[threadId]);
  await c.query(`INSERT INTO whatsapp_fluxo_estados_experimentais(thread_id,bloco_atual,aguardando_cliente,versao_publicada_em,reiniciado_em)
   VALUES($1,$2,true,$3,now()) ON CONFLICT(thread_id) DO UPDATE SET bloco_atual=EXCLUDED.bloco_atual,
   aguardando_cliente=true,versao_publicada_em=EXCLUDED.versao_publicada_em,reiniciado_em=EXCLUDED.reiniciado_em,atualizado_em=now()`,[threadId,atual.id,versao]);
  await c.query("COMMIT");
  return {ok:true,bloco_inicial:atual.id,publicado_em:versao,processo_id_preservado:t.rows[0].processo_id,modo_ia_preservado:t.rows[0].modo_atendimento};
 }catch(error){await c.query("ROLLBACK").catch(()=>{});throw error;}
 finally{c.release();}
}
