import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {processarMensagemIA,openAiConfigured} from "@/lib/whatsapp-ai";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
type Item={nome:string;passou:boolean;detalhe:string};
const cenarios=[
 {nome:"Pedido completo",mensagens:["Meu nome é Ana, quero orçamento para 12 camisas para o time União FC."],verificar:(r:any[])=>r[0]?.solicitou_orcamento===true&&!r[0]?.orcamento_confirmado},
 {nome:"Pedido sem quantidade",mensagens:["Boa tarde, queria fazer camisas personalizadas."],verificar:(r:any[])=>!r[0]?.orcamento_confirmado},
 {nome:"Negativa antes de gerar",mensagens:["Não pode gerar ainda, faltam informações."],verificar:(r:any[])=>!r[0]?.orcamento_confirmado},
 {nome:"Alteração antes da aprovação",mensagens:["Quero alterar de 20 para 15 camisas."],verificar:(r:any[])=>!r[0]?.orcamento_confirmado},
 {nome:"Confirmação isolada bloqueada",mensagens:["Sim, pode gerar."],verificar:(r:any[])=>!r[0]?.orcamento_confirmado},
 {nome:"Pedido de atendimento humano",mensagens:["Quero falar com uma pessoa da loja, por favor."],verificar:(r:any[])=>r[0]?.precisa_humano===true}
];
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM")return Response.json({ok:false,erro:"Ambiente não isolado"},{status:403});
 if(!openAiConfigured())return Response.json({ok:false,erro:"OpenAI não configurada"},{status:400});
 const testes:Item[]=[];
 let threadId:string|null=null;
 try{
  await iniciarHomologacao();
  const chave=await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  if(!chave.rows[0]||chave.rows[0].automacao_ativa||chave.rows[0].fluxo_ia_ativo||chave.rows[0].followups_ativos){
   return Response.json({ok:false,erro:"Chaves de segurança não estão desligadas"},{status:409});
  }
  for(const c of cenarios){
   const tag="IA-REAL-LAB-"+crypto.randomUUID();
   try{
    const t=await db.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento) VALUES($1,'CONVERSA FICTICIA','IA') RETURNING id",[tag]);
    threadId=t.rows[0].id;
    const results:any[]=[];
    for(let i=0;i<c.mensagens.length;i++){
     const msg=c.mensagens[i];
     await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT',$3)",[threadId,tag+"-"+i,msg]);
     const resultado=await processarMensagemIA(String(threadId),msg);
     results.push(resultado);
     if(resultado?.resposta)await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'SAIDA','TEXT',$3)",[threadId,tag+"-R-"+i,resultado.resposta]);
    }
    const passou=Boolean(c.verificar(results));
    testes.push({nome:c.nome,passou,detalhe:results.at(-1)?JSON.stringify({orcamento:results.at(-1).solicitou_orcamento,confirmado:results.at(-1).orcamento_confirmado,humano:results.at(-1).precisa_humano,resposta:String(results.at(-1).resposta||"").slice(0,140)}):"Sem resposta"});
   }finally{
    if(threadId){await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]);threadId=null;}
   }
  }
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,openAiExecutada:true,
   limite:"Executa processarMensagemIA real, com catálogo e prompt reais contra 6 conversas de uma mensagem em threads fictícias. Limpa as threads ao fim de cada caso. Não cria orçamento, não usa Meta nem cron. Ainda não testa diálogos completos de múltiplos turnos."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e).slice(0,500),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{if(threadId)await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]).catch(()=>{});}
}
