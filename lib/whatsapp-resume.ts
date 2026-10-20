import {db} from "@/lib/db";
import {processarMensagemIA} from "@/lib/whatsapp-ai";
import {obterFluxoPublicadoParaIA} from "@/lib/whatsapp-flow-runtime";
import {mensagemColetaDoFluxo} from "@/lib/whatsapp-orcamento-mensagem";
import {enviarTextoWhatsapp,metaWhatsappConfigured} from "@/lib/meta-whatsapp";

export function textoRetomadaOrcamento(fluxo:any,dados:Record<string,any>){
 const coleta=fluxo.nodes.find((n:any)=>n.id==="solicitar-dados-orcamento-pos-catalogo");
 const confirmar=fluxo.nodes.find((n:any)=>n.id==="confirmar-dados-orcamento");
 if(!fluxo.disponivel||!coleta||!confirmar)return null;
 const itens=Array.isArray(dados.itens_orcamento)?dados.itens_orcamento:[];
 const verificacoes=(itens.length?itens:[{}]).map((i:any)=>mensagemColetaDoFluxo(String(coleta.text||""),{...dados,itens_orcamento:[i]}));
 const falta=verificacoes.find((c:any)=>!c.ok||!c.completo);
 if(falta)return falta.ok?falta.texto:null;
 if(!itens.length)return null;
 const resumo=["Responsável: "+dados.nome_cliente,
  dados.equipe_empresa?"Equipe: "+dados.equipe_empresa:"",
  ...itens.map((i:any)=>String(i.quantidade)+" × "+String(i.descricao)+(i.modelo?" — "+i.modelo:""))
 ].filter(Boolean).join("\n");
 const texto=String(confirmar.text||"").replaceAll("{resumo_do_orcamento}",resumo);
 if(!texto.trim()||/\{[a-z_][a-z0-9_]*\}/i.test(texto))return null;
 return texto+(confirmar.choices?.length?"\n\n"+confirmar.choices.join("\n"):"");
}

// Called only by an authenticated, explicit per-conversation activation.
// Never creates budgets, PDFs, sales, payments or production.
export async function retomarConversaIA(threadId:string){
 const cfg=await db.query("SELECT automacao_ativa,ia_24h,fluxo_ia_ativo FROM whatsapp_configuracao WHERE id=1");
 if(!cfg.rows[0]?.automacao_ativa||!cfg.rows[0]?.ia_24h||!cfg.rows[0]?.fluxo_ia_ativo)
  return {enviada:false,motivo:"A IA da conversa foi ligada, mas as chaves gerais não permitem a retomada."};
 if(!metaWhatsappConfigured())return {enviada:false,motivo:"Provedor WhatsApp indisponível."};
 const c=await db.connect();
 let reserva:string|null=null;
 try{
  // Serializes repeated clicks without holding a row lock during AI inference.
  const lock=await c.query("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS ok",["ia-retomada:"+threadId]);
  if(!lock.rows[0]?.ok)return {enviada:false,motivo:"A retomada desta conversa já está em andamento."};
  const thread=await db.query("SELECT id,wa_id,phone_number_id,modo_atendimento,aguardando_humano FROM whatsapp_threads WHERE id=$1",[threadId]);
  const t=thread.rows[0];
  if(!t||t.modo_atendimento!=="IA"||t.aguardando_humano)return {enviada:false,motivo:"Conversa não está liberada para IA."};
  const canon=(v:string)=>{const n=String(v||"").replace(/\D/g,"");return n.startsWith("55")&&n.length===13&&n[4]==="9"?n.slice(0,4)+n.slice(5):n;};
  if(process.env.WHATSAPP_IA_TEST_ONLY==="true"&&(!process.env.WHATSAPP_IA_TEST_WA_ID||canon(t.wa_id)!==canon(process.env.WHATSAPP_IA_TEST_WA_ID)))
   return {enviada:false,motivo:"Conversa fora do contato autorizado no modo de teste."};
  const ultima=await db.query("SELECT id,direcao,texto,criado_em FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL ORDER BY criado_em DESC,id DESC LIMIT 1",[threadId]);
  const base=ultima.rows[0];
  if(!base||base.direcao!=="ENTRADA"||!String(base.texto||"").trim())
   return {enviada:false,motivo:"Não há mensagem de texto pendente do cliente para retomar."};
  if(Date.now()-new Date(base.criado_em).getTime()>24*60*60*1000)
   return {enviada:false,motivo:"A janela de 24 horas encerrou. Aguarde uma nova mensagem do cliente."};
  const anterior=await db.query("SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND raw_json->>'origem'='IA_RETOMADA' AND raw_json->>'base_message_id'=$2 LIMIT 1",[threadId,String(base.id)]);
  if(anterior.rowCount)return {enviada:false,motivo:"Esta mensagem já possui uma retomada registrada; confira o histórico."};
  const [ai,fluxo]=await Promise.all([processarMensagemIA(threadId,base.texto,{lerHistoricoCompleto:true}),obterFluxoPublicadoParaIA()]);
  if(!ai)return {enviada:false,motivo:"A IA não conseguiu ler o histórico. Confira a configuração e os créditos."};
  // Resuming never replays an old authorization or commercial operation.
  if(!ai.solicitou_orcamento||ai.orcamento_confirmado||ai.solicitou_reposicao||ai.precisa_humano)
   return {enviada:false,motivo:"O histórico foi lido; a próxima etapa exige processamento específico ou atendimento humano. Nenhuma operação comercial foi repetida."};
  const controle=ai.dados_coletados?.__controle;
  const pendentes=controle&&typeof controle==="object"&&"alteracoes_pendentes" in controle
   ?controle.alteracoes_pendentes:null;
  if(pendentes&&typeof pendentes==="object"&&Object.keys(pendentes).length)
   return {enviada:false,motivo:"O histórico contém alterações ainda não confirmadas. Confira os dados antes de retomar."};
  const texto=textoRetomadaOrcamento(fluxo,ai.dados_coletados||{});
  if(!texto)return {enviada:false,motivo:"Não foi possível obter uma próxima mensagem segura do fluxo publicado."};
  await c.query("BEGIN");
  const estado=await c.query("SELECT modo_atendimento,aguardando_humano FROM whatsapp_threads WHERE id=$1 FOR UPDATE",[threadId]);
  const atual=await c.query("SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL ORDER BY criado_em DESC,id DESC LIMIT 1",[threadId]);
  if(estado.rows[0]?.modo_atendimento!=="IA"||estado.rows[0]?.aguardando_humano||String(atual.rows[0]?.id)!==String(base.id)){
   await c.query("ROLLBACK");
   return {enviada:false,motivo:"A conversa mudou durante a leitura; nenhuma resposta antiga foi enviada."};
  }
  // Persist intent before Meta: an uncertain response must never auto-retry.
  const r=await c.query("INSERT INTO whatsapp_thread_mensagens(thread_id,direcao,tipo,texto,status,raw_json) VALUES($1,'SAIDA','TEXT',$2,'PENDENTE',$3) RETURNING id",
   [threadId,texto,{origem:"IA_RETOMADA",base_message_id:String(base.id)}]);
  reserva=r.rows[0].id;
  await c.query("UPDATE whatsapp_threads SET resumo_ia=$2,dados_coletados=$3,erro_ia=NULL,atualizado_em=now() WHERE id=$1",[threadId,ai.resumo,ai.dados_coletados]);
  await c.query("COMMIT");
  await c.query("BEGIN");
  const antesEnvio=await c.query("SELECT modo_atendimento,aguardando_humano FROM whatsapp_threads WHERE id=$1 FOR UPDATE",[threadId]);
  const ultimaAntes=await c.query("SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL ORDER BY criado_em DESC,id DESC LIMIT 1",[threadId]);
  if(antesEnvio.rows[0]?.modo_atendimento!=="IA"||antesEnvio.rows[0]?.aguardando_humano||String(ultimaAntes.rows[0]?.id)!==String(reserva)){
   await c.query("UPDATE whatsapp_thread_mensagens SET status='CANCELADA' WHERE id=$1",[reserva]);
   await c.query("COMMIT");
   return {enviada:false,motivo:"A conversa mudou antes do envio; retomada cancelada."};
  }
  const envio=await enviarTextoWhatsapp(t.wa_id,texto,t.phone_number_id,{automatico:true,origem:"IA_RETOMADA"});
  if(!envio?.messages?.[0]?.id)throw Error("Envio não confirmado pelo WhatsApp.");
  await c.query("UPDATE whatsapp_thread_mensagens SET status='ENVIADA',meta_message_id=$2 WHERE id=$1",[reserva,envio.messages[0].id]);
  await c.query("UPDATE whatsapp_threads SET ultima_mensagem=$2,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$1",[threadId,texto]);
  await c.query("COMMIT");
  return {enviada:true,motivo:"Histórico lido e próxima pergunta do orçamento enviada."};
 }catch{
  await c.query("ROLLBACK").catch(()=>{});
  if(reserva)await db.query("UPDATE whatsapp_thread_mensagens SET status='REVISAR' WHERE id=$1",[reserva]).catch(()=>{});
  return {enviada:false,motivo:reserva?"Retomada com envio incerto. Confira o histórico antes de reenviar.":"Não foi possível retomar a conversa. Confira a conexão e os créditos da IA."};
 }finally{
  await c.query("SELECT pg_advisory_unlock(hashtextextended($1,0))",["ia-retomada:"+threadId]).catch(()=>{});
  c.release();
 }
}
