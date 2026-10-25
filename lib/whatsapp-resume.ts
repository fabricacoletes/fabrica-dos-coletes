import {reconciliarOrcamentoVinculado} from "@/lib/whatsapp-budget-reconciliation-store";
import {lerEstadoFluxo} from "@/lib/whatsapp-flow-experimental-state";
import {contatoAutorizadoTesteIA} from "@/lib/whatsapp-test-contacts";
import {db} from "@/lib/db";
import {executarRespostaPublicada} from "@/lib/whatsapp-published-response";
import {mensagemColetaDoFluxo} from "@/lib/whatsapp-orcamento-mensagem";
import {metaWhatsappConfigured} from "@/lib/meta-whatsapp";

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

// Retomada usa o mesmo executor restrito das novas mensagens.
export async function retomarConversaIA(threadId:string){
 const cfg=await db.query("SELECT automacao_ativa,ia_24h,fluxo_ia_ativo FROM whatsapp_configuracao WHERE id=1");
 if(!cfg.rows[0]?.automacao_ativa||!cfg.rows[0]?.ia_24h||!cfg.rows[0]?.fluxo_ia_ativo)
  return {enviada:false,motivo:"As chaves gerais não permitem a retomada."};
 if(!metaWhatsappConfigured())return {enviada:false,motivo:"Provedor WhatsApp indisponível."};
 const t=(await db.query("SELECT wa_id,phone_number_id,processo_id,dados_coletados,modo_atendimento FROM whatsapp_threads WHERE id=$1",[threadId])).rows[0];
 if(!t)return {enviada:false,motivo:"Conversa não encontrada."};
 if(process.env.WHATSAPP_IA_TEST_ONLY==="true"&&!contatoAutorizadoTesteIA(t.wa_id))
  return {enviada:false,motivo:"Conversa fora do contato autorizado para teste."};
 // Continuar a coleta/confirmacão publicada sem fabricar uma resposta do cliente.
 // Orçamentos já enviados e contextos reiniciados continuam preservados.
 if(t.processo_id){
  const processo=await db.query("SELECT id,fase,status FROM processos WHERE id=$1 LIMIT 1",[t.processo_id]);
  const atual=processo.rows[0];
  if(atual){
   const resultado=await reconciliarOrcamentoVinculado(threadId);
   if(!resultado.retomada)return resultado;
   if(Date.now()-new Date(resultado.retomada.criadoEm).getTime()>=24*60*60*1000)
    return {...resultado,retomada:null,motivo:"Histórico recuperado; janela de 24 horas encerrada. Nenhuma mensagem enviada."};
   return executarRespostaPublicada({threadId,mensagemId:resultado.retomada.mensagemId,texto:"",waId:t.wa_id,phoneNumberId:t.phone_number_id,
    retomadaVinculada:{historicoId:resultado.retomada.historicoId}});
  }
 }
 const base=(await db.query("SELECT id,direcao,texto,criado_em FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL AND direcao=\'ENTRADA\' ORDER BY criado_em DESC,id DESC LIMIT 1",[threadId])).rows[0];
 // Ativar a IA não deve provocar erro nem reprocessar uma entrada de áudio,
 // imagem ou documento sem transcrição textual utilizável.
 if(!base||base.direcao!=="ENTRADA"||!String(base.texto||"").trim()){
  await db.query("UPDATE whatsapp_threads SET erro_ia=NULL WHERE id=$1",[threadId]);
  return {enviada:false,aguardandoNovaMensagem:true,motivo:"IA ativada; aguardando nova mensagem do cliente. Histórico preservado."};
 }
 // Uma mensagem já respondida por um vendedor não pode ser reproduzida
 // automaticamente quando a IA é religada.
 const posterior=await db.query(`SELECT EXISTS(
   SELECT 1 FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'
    AND excluido_em IS NULL AND criado_em >= $2::timestamptz
 ) AS respondida`,[threadId,base.criado_em]);
 if(posterior.rows[0]?.respondida){
  await db.query("UPDATE whatsapp_threads SET erro_ia=NULL WHERE id=$1",[threadId]);
  return {enviada:false,aguardandoNovaMensagem:true,motivo:"Última mensagem já atendida; aguardando nova mensagem do cliente."};
 }
 // Reiniciar IA estabelece um novo ponto de partida. Não reproduzir mensagens
 // recebidas antes do reinício ao simplesmente alternar IA OFF -> IA ON.
 const ponto=await lerEstadoFluxo(threadId);
 // Compatibilidade com reinícios realizados antes da criação do marco explícito.
 const limite=ponto.reiniciado_em||((ponto.bloco_atual==="primeira-mensagem"&&ponto.aguardando_cliente===true)?ponto.atualizado_em:null);
 if(limite&&new Date(base.criado_em).getTime()<=new Date(limite).getTime()){
   await db.query("UPDATE whatsapp_threads SET erro_ia=NULL WHERE id=$1",[threadId]);
   return {enviada:false,motivo:"IA ativada. Aguardando nova mensagem após reiniciar o contexto."};
 }
 if(Date.now()-new Date(base.criado_em).getTime()>24*60*60*1000)return {enviada:false,motivo:"Aguarde nova mensagem: janela de 24 horas encerrada."};
 return executarRespostaPublicada({threadId,mensagemId:String(base.id),texto:base.texto,waId:t.wa_id,phoneNumberId:t.phone_number_id,retomarHistorico:true});
}


