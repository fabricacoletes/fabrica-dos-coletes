import {normalizarNomeCadastro} from "@/lib/commercial-name";
import {nomeCompletoConfirmado} from "@/lib/whatsapp-customer-name";

/** Memória e nome do cliente vinculado são gravados atomicamente; não altera o processo. */
export async function salvarColetaPublicada(c:any,args:{threadId:string;dados:any;resumo:string;anteriores:any;nomeAnterior:string|null}){
 const confirmado=nomeCompletoConfirmado(args.dados);
 const nome=confirmado?normalizarNomeCadastro(confirmado):null;
 try{
  await c.query("BEGIN");
  const t=await c.query("SELECT cliente_id,nome FROM whatsapp_threads WHERE id=$1 FOR UPDATE",[args.threadId]);
  if(t.rows.length!==1||String(t.rows[0].nome??"")!==String(args.nomeAnterior??""))throw Error("Nome da conversa mudou durante a coleta.");
  const r=await c.query(`UPDATE whatsapp_threads SET dados_coletados=$2::jsonb,resumo_ia=$3,nome=COALESCE($5,nome),atualizado_em=now()
   WHERE id=$1 AND dados_coletados IS NOT DISTINCT FROM $4::jsonb AND modo_atendimento='IA'
    AND COALESCE(aguardando_humano,false)=false RETURNING id`,
   [args.threadId,JSON.stringify(args.dados),args.resumo,args.anteriores===null?null:JSON.stringify(args.anteriores),nome]);
  if(r.rowCount!==1)throw Error("Dados da conversa mudaram durante a coleta.");
  if(nome&&t.rows[0].cliente_id){
   const cliente=await c.query("UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2 AND ativo=true RETURNING id",[nome,t.rows[0].cliente_id]);
   if(cliente.rowCount!==1)throw Error("Cliente vinculado indisponível para atualizar o nome.");
  }
  await c.query("COMMIT");
 }catch(error){await c.query("ROLLBACK").catch(()=>{});throw error;}
}
