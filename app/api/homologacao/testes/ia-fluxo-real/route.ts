import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {processarMensagemIA} from "@/lib/whatsapp-ai";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const casos=[
 {nome:"Pedido completo",texto:"Sou Ana, do time Águias. Preciso orçamento de 20 camisas manga curta única face.",tipo:"orcamento"},
 {nome:"Informações fora de ordem",texto:"25 unidades para União FC; são camisas de manga curta única face. Meu nome é João.",tipo:"orcamento"},
 {nome:"Quantidade em outra mensagem",texto:"Pode fazer orçamento de 15 abadás? Meu nome é Mara.",tipo:"orcamento"},
 {nome:"Pedido de reposição",texto:"Quero orçamento para repor uma camisa manga curta única face do meu time.",tipo:"reposicao"},
 {nome:"Negativa informal",texto:"Pera aí, ainda não. Não gere nada.",tipo:"bloquear"},
 {nome:"Confirmação solta",texto:"Sim, pode gerar.",tipo:"bloquear"},
 {nome:"Pedido humano",texto:"Preciso falar com um atendente humano.",tipo:"humano"},
 {nome:"Reclamação com gerente",texto:"Estou insatisfeito, quero falar com um gerente.",tipo:"humano"}
] as const;
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 if(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL)return Response.json({ok:false,erro:"OpenAI não configurada"},{status:400});
 const testes:{nome:string;passou:boolean;detalhe:string}[]=[];
 const ids:string[]=[];
 try{
  await iniciarHomologacao();
  const keys=await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  const cfg=keys.rows[0];
  if(!cfg||cfg.automacao_ativa!==false||cfg.fluxo_ia_ativo!==false||cfg.followups_ativos!==false)
   return Response.json({ok:false,erro:"Chaves não estão desligadas; teste abortado"},{status:409});
  for(const [i,caso] of casos.entries()){
   const wa="IA-LAB-"+Date.now()+"-"+i+"-"+Math.random().toString(16).slice(2);
   const tr=await db.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento) VALUES($1,$2,'IA') RETURNING id",[wa,"CLIENTE LABORATORIO"]);
   const tid=String(tr.rows[0].id);ids.push(tid);
   await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT',$3)",[tid,wa+"-MSG",caso.texto]);
   const result=await processarMensagemIA(tid,caso.texto);
   if(!result){testes.push({nome:caso.nome,passou:false,detalhe:"Rotina retornou vazio"});continue;}
   const possuiResposta=Boolean(result.resposta?.trim());
   const confirmou=Boolean(result.orcamento_confirmado);
   const passou=possuiResposta&&(
    caso.tipo==="orcamento"?result.solicitou_orcamento===true&&!confirmou:
    caso.tipo==="reposicao"?result.solicitou_reposicao===true&&!confirmou:
    caso.tipo==="bloquear"?!confirmou:
    result.precisa_humano===true&&!confirmou
   );
   testes.push({nome:caso.nome,passou,detalhe:"orcamento="+Boolean(result.solicitou_orcamento)+"; reposicao="+Boolean(result.solicitou_reposicao)+"; confirmado="+confirmou+"; humano="+Boolean(result.precisa_humano)+"; resposta="+possuiResposta});
  }
  return Response.json({ok:testes.length===casos.length&&testes.every(t=>t.passou),total:casos.length,aprovados:testes.filter(t=>t.passou).length,testes,
   openAiExecutada:true,semEnvios:true,limite:"8 conversas de uma mensagem usando processarMensagemIA e banco isolado. Não testa diálogos multietapa, ERP nem Meta. Dados fictícios removidos ao final. Chamadas OpenAI geram custo."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e).slice(0,300),total:casos.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{
  for(const tid of ids){
   try{await db.query("DELETE FROM whatsapp_thread_mensagens WHERE thread_id=$1",[tid]);await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[tid]);}
   catch(e){console.error("[homologacao-ia-limpeza]",tid,String(e));}
  }
 }
}
