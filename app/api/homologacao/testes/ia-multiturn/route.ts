import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {processarMensagemIA,openAiConfigured} from "@/lib/whatsapp-ai";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const casos=[
 {nome:"Pedido com dados em mensagens separadas",mensagens:["Quero fazer orçamento de camisas.","Meu nome é Ana, time União FC.","São 12 camisas manga curta única face."],tipo:"orcamento"},
 {nome:"Mudança antes de gerar",mensagens:["Quero orçamento de 20 camisas manga curta única face.","Corrigindo: preciso de 15 camisas."],tipo:"alteracao"},
 {nome:"Negativa depois de solicitação",mensagens:["Preciso de orçamento de 10 camisas.","Pera aí, ainda não quero gerar."],tipo:"negativa"},
 {nome:"Confirmação sem pergunta explícita",mensagens:["Gostaria de orçamento para 20 camisas.","Sim, pode gerar."],tipo:"sem_contexto"},
 {nome:"Pedido humano após orçamento",mensagens:["Quero orçamento para 12 camisas.","Prefiro falar com atendente humano."],tipo:"humano"}
] as const;
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||!openAiConfigured())return Response.json({ok:false,erro:"Homologação isolada com OpenAI obrigatória"},{status:403});
 const testes:{nome:string;passou:boolean;detalhe:string}[]=[];
 let threadId:string|null=null;
 try{
  await iniciarHomologacao();
  const cfg=await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  const c=cfg.rows[0];
  if(!c||c.automacao_ativa!==false||c.fluxo_ia_ativo!==false||c.followups_ativos!==false)
   return Response.json({ok:false,erro:"Automação ligada no banco de homologação; teste bloqueado"},{status:409});
  for(const caso of casos){
   const tag="MULTITURN-LAB-"+crypto.randomUUID();
   const t=await db.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento) VALUES($1,'CLIENTE FICTICIO','IA') RETURNING id",[tag]);
   threadId=String(t.rows[0].id);
   try{
    const resultados:any[]=[];
    const historico:{role:string;content:string}[]=[];
    for(let i=0;i<caso.mensagens.length;i++){
     const msg=caso.mensagens[i];
     await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT',$3)",[threadId,tag+"-"+i,msg]);
     historico.push({role:"user",content:msg});
     const resultado=await processarMensagemIA(threadId,msg);
     resultados.push(resultado);
     if(resultado?.dados_coletados)await db.query("UPDATE whatsapp_threads SET dados_coletados=$2::jsonb,resumo_ia=$3 WHERE id=$1",[threadId,JSON.stringify(resultado.dados_coletados),String(resultado.resumo||"")]);
     if(resultado?.resposta){
      await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'SAIDA','TEXT',$3)",[threadId,tag+"-R-"+i,resultado.resposta]);
      historico.push({role:"assistant",content:resultado.resposta});
     }
    }
    const ultimo=resultados.at(-1);
    const naoGerou=resultados.every(r=>!r?.orcamento_confirmado);
    const permitido=verificarAutorizacaoGeracao(historico,caso.mensagens.at(-1)||"").permitido;
    const passou=Boolean(ultimo?.resposta)&&(
      caso.tipo==="humano"?ultimo.precisa_humano===true&&naoGerou:
      caso.tipo==="orcamento"?resultados.some(r=>r?.solicitou_orcamento===true)&&naoGerou:
      caso.tipo==="alteracao"?naoGerou:
      caso.tipo==="negativa"?naoGerou:
      naoGerou
    );
    testes.push({nome:caso.nome,passou,detalhe:"resposta="+Boolean(ultimo?.resposta)+"; semGeracao="+naoGerou+"; humano="+Boolean(ultimo?.precisa_humano)+"; autorizacaoHistorico="+permitido});
   }finally{
    if(threadId){
     await db.query("DELETE FROM whatsapp_thread_mensagens WHERE thread_id=$1",[threadId]);
     await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]);
     threadId=null;
    }
   }
  }
  return Response.json({ok:testes.length===casos.length&&testes.every(t=>t.passou),total:casos.length,aprovados:testes.filter(t=>t.passou).length,testes,openAiExecutada:true,
   limite:"5 diálogos de 2 a 3 mensagens usando processarMensagemIA, persistência fictícia do estado e PostgreSQL isolado. Não emite orçamentos, não envia WhatsApp nem aciona Meta/cron. Não representa validação completa do fluxo de produção."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e).slice(0,400),total:casos.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{if(threadId){await db.query("DELETE FROM whatsapp_thread_mensagens WHERE thread_id=$1",[threadId]).catch(()=>{});await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]).catch(()=>{});}}
}
