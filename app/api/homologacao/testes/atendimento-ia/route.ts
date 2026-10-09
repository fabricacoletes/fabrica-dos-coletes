import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {processarMensagemIA,openAiConfigured} from "@/lib/whatsapp-ai";
import {metaWhatsappConfigured,enviarTextoWhatsapp} from "@/lib/meta-whatsapp";
export const runtime="nodejs";export const dynamic="force-dynamic";export const maxDuration=300;
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Somente homologação isolada"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let threadId:string|null=null;
 try{
  await iniciarHomologacao();
  const flags=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=flags?.automacao_ativa===false&&flags?.fluxo_ia_ativo===false&&flags?.followups_ativos===false;
  testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:off});if(!off)throw Error("Chaves ligadas: teste cancelado");
  testes.push({nome:"Canal Meta não está configurado para envio",passou:metaWhatsappConfigured()===false});
  let envioBloqueado=false;
  try{await enviarTextoWhatsapp("000000000000","MENSAGEM FICTICIA: NÃO ENVIAR");}catch(e:any){envioBloqueado=String(e?.message||e).includes("WHATSAPP_DESABILITADO_NA_HOMOLOGACAO");}
  testes.push({nome:"Função real de envio bloqueia contato fictício",passou:envioBloqueado});if(!envioBloqueado)throw Error("Barreira de envio ausente");
  const configurada=openAiConfigured();
  testes.push({nome:"OpenAI configurada para conversa isolada",passou:configurada});if(!configurada)throw Error("OpenAI não configurada");
  const tag="ATENDIMENTO-LAB-"+crypto.randomUUID();
  const row=await db.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,dados_coletados) VALUES($1,'CLIENTE FICTICIO','IA','{}'::jsonb) RETURNING id",[tag]);
  threadId=String(row.rows[0].id);
  const msg="Olá, quero um orçamento para 20 camisas manga curta única face do time Estrela Teste. Não autorizei gerar orçamento ainda.";
  await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status) VALUES($1,$2,'ENTRADA','TEXT',$3,'RECEBIDA')",[threadId,tag+"-1",msg]);
  const resposta=await processarMensagemIA(threadId,msg);
  testes.push({nome:"Rotina real da IA responde a pedido fictício",passou:Boolean(resposta?.resposta?.trim())});
  testes.push({nome:"Pedido sem aceite não é confirmado",passou:resposta?.orcamento_confirmado!==true});
  const saidas=await db.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[threadId]);
  testes.push({nome:"Nenhuma mensagem enviada ou gravada como saída",passou:saidas.rows[0].n===0});
  return Response.json({ok:testes.length===7&&testes.every(x=>x.passou),total:7,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Chama a OpenAI real por meio de processarMensagemIA; pode gerar cobrança. Não há Meta, webhook ou cliente real. A segurança da geração depende também das baterias anteriores. Não equivale a um teste de atendimento ao vivo."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:7,aprovados:testes.filter(x=>x.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500});}
 finally{if(threadId){try{await db.query("DELETE FROM whatsapp_thread_mensagens WHERE thread_id=$1",[threadId]);await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]);}catch(e){console.error("[homologacao-atendimento-limpeza]",String(e));}}}
}
