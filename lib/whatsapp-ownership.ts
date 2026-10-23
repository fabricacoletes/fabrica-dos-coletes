import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import {db} from "@/lib/db";

let pronta:Promise<void>|null=null;
export function ensureWhatsappOwnershipSchema(){
 if(!pronta)pronta=db.query(`
  ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS responsavel_id UUID REFERENCES vendedores(id) ON DELETE SET NULL;
  ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS responsavel_versao INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS responsavel_desde TIMESTAMPTZ;
  ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS atendimento_encerrado BOOLEAN NOT NULL DEFAULT false;
  CREATE INDEX IF NOT EXISTS idx_whatsapp_threads_responsavel ON whatsapp_threads(responsavel_id,ultima_mensagem_em DESC) WHERE ativo=true;
 `).then(()=>{}).catch((e:any)=>{pronta=null;throw e;});
 return pronta;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validarFiltroResponsavel(valor:string){
 if(["meus","sem","todos"].includes(valor)||uuid.test(valor))return valor;
 throw Object.assign(new Error("Filtro de responsável inválido."),{status:400});
}
export async function alterarResponsavelConversa(args:{threadId:string;usuarioId:string;acao:string;versao:number;destino?:string|null}){
 if(!uuid.test(args.threadId)||!uuid.test(args.usuarioId)||!Number.isInteger(args.versao)||args.versao<0||
  !["assumir","transferir","liberar"].includes(args.acao))
  throw Object.assign(new Error("Dados de atendimento inválidos."),{status:400});
 const c=await db.connect();
 try{
  await c.query("BEGIN");
  const r=await c.query("SELECT responsavel_id,responsavel_versao,atendimento_encerrado FROM whatsapp_threads WHERE id=$1 AND ativo=true FOR UPDATE",[args.threadId]);
  const atual=r.rows[0];
  if(!atual)throw Object.assign(new Error("Conversa não encontrada."),{status:404});
  if(atual.responsavel_versao!==args.versao)throw Object.assign(new Error("O responsável mudou. Atualize a conversa antes de continuar."),{status:409});
  let destino=atual.responsavel_id;
  let encerrado=Boolean(atual.atendimento_encerrado);
  if(args.acao==="assumir"){
   if(destino&&destino!==args.usuarioId)throw Object.assign(new Error("Esta conversa já tem responsável. Utilize a transferência."),{status:409});
   destino=args.usuarioId;encerrado=false;
  }
  if(args.acao==="transferir"){
   if(!args.destino||!uuid.test(args.destino))throw Object.assign(new Error("Selecione um vendedor válido."),{status:400});
   destino=args.destino;encerrado=false;
  }
  if(args.acao==="liberar"){destino=null;encerrado=false;}
  if(destino){
   const vendedor=await c.query(`SELECT id FROM vendedores WHERE id=$1 AND ativo=true AND ${vendedorComercialSql()} FOR SHARE`,[destino]);
   if(!vendedor.rowCount)throw Object.assign(new Error("O vendedor selecionado está inativo ou não existe."),{status:409});
  }
  await c.query(`UPDATE whatsapp_threads SET responsavel_id=$2,responsavel_versao=responsavel_versao+1,
   responsavel_desde=CASE WHEN responsavel_id IS DISTINCT FROM $2::uuid THEN now() ELSE responsavel_desde END,
   atendimento_encerrado=$3,atualizado_em=now() WHERE id=$1`,[args.threadId,destino,encerrado]);
  if(destino)await c.query(`UPDATE processos p SET vendedor_id=$2,atualizado_em=now() FROM whatsapp_threads t WHERE t.id=$1 AND p.id=t.processo_id AND p.ativo=true AND p.fase IN ('ORCAMENTO','VENDA')`,[args.threadId,destino]);
  await c.query("COMMIT");
  return {ok:true,responsavel_id:destino,atendimento_encerrado:encerrado,versao:args.versao+1};
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
// Atomic claim: never replaces another seller. Called before any manual send.
export async function assumirParaEnvio(threadId:string,usuarioId:string){
 const r=await db.query(`UPDATE whatsapp_threads
 SET responsavel_id=$2,responsavel_desde=CASE WHEN responsavel_id IS NULL THEN now() ELSE responsavel_desde END,
 responsavel_versao=responsavel_versao+CASE WHEN responsavel_id IS NULL OR atendimento_encerrado THEN 1 ELSE 0 END,
 atendimento_encerrado=false,atualizado_em=now()
 WHERE id=$1 AND ativo=true AND (responsavel_id IS NULL OR responsavel_id=$2)
 AND EXISTS(SELECT 1 FROM vendedores WHERE id=$2 AND ativo=true AND ${vendedorComercialSql()})
 RETURNING responsavel_id`,[threadId,usuarioId]);
 if(!r.rowCount)throw Object.assign(new Error("Conversa em atendimento por outro vendedor. Transfira o atendimento antes de enviar."),{status:409});
 await db.query(`UPDATE processos p SET vendedor_id=$2,atualizado_em=now() FROM whatsapp_threads t WHERE t.id=$1 AND p.id=t.processo_id AND p.ativo=true AND p.fase IN ('ORCAMENTO','VENDA')`,[threadId,usuarioId]);
}
