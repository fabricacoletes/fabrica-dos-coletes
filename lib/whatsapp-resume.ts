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
 const t=(await db.query("SELECT wa_id,phone_number_id FROM whatsapp_threads WHERE id=$1",[threadId])).rows[0];
 if(!t)return {enviada:false,motivo:"Conversa não encontrada."};
 const canon=(v:string)=>{const n=String(v||"").replace(/\D/g,"");return n.startsWith("55")&&n.length===13&&n[4]==="9"?n.slice(0,4)+n.slice(5):n;};
 if(process.env.WHATSAPP_IA_TEST_ONLY==="true"&&(!process.env.WHATSAPP_IA_TEST_WA_ID||canon(t.wa_id)!==canon(process.env.WHATSAPP_IA_TEST_WA_ID)))
  return {enviada:false,motivo:"Conversa fora do contato autorizado para teste."};
 const base=(await db.query("SELECT id,direcao,texto,criado_em FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND excluido_em IS NULL ORDER BY criado_em DESC,id DESC LIMIT 1",[threadId])).rows[0];
 if(!base||base.direcao!=="ENTRADA"||!String(base.texto||"").trim())return {enviada:false,motivo:"Não há texto pendente para retomar."};
 if(Date.now()-new Date(base.criado_em).getTime()>24*60*60*1000)return {enviada:false,motivo:"Aguarde nova mensagem: janela de 24 horas encerrada."};
 return executarRespostaPublicada({threadId,mensagemId:String(base.id),texto:base.texto,waId:t.wa_id,phoneNumberId:t.phone_number_id});
}
