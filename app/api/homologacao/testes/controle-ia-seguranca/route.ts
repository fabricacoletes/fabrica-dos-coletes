import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {controlarIaConversa} from "@/lib/whatsapp-conversation-control";
import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({erro:"Ambiente isolado obrigatório"},{status:403});
 await ensureWhatsappInboxSchema();
 const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
 if(f?.automacao_ativa!==false||f?.fluxo_ia_ativo!==false||f?.followups_ativos!==false)return Response.json({erro:"Mantenha automações desligadas"},{status:409});
 const wa="HOMOLOG-SEG61-"+crypto.randomUUID();let id:string|undefined;const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const ai={resposta:"Qual tamanho fictício?",resumo:"Dados fictícios preservados",dados_coletados:{nome:"Joana Fictícia"},precisa_humano:false,motivo_humano:null} as any;
 try{
  id=(await db.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ia_pausada_manual,dados_coletados) VALUES($1,'TESTE SEG61','HUMANO',true,'{\"anterior\":\"preservado\"}') RETURNING id",[wa])).rows[0].id;
  const read=async()=>(await db.query("SELECT * FROM whatsapp_threads WHERE id=$1 AND wa_id=$2",[id,wa])).rows[0];
  add("Três automações globais desligadas",true);
  let calls=0;await controlarIaConversa(id!,false,async()=>{calls++;return ai;});let t=await read();add("Desligar não chama interpretação e mantém pausa",calls===0&&t.modo_atendimento==="HUMANO"&&t.ia_pausada_manual);
  await controlarIaConversa(id!,true,async()=>ai);t=await read();add("Retomada controlada preserva dados e prepara resposta",t.modo_atendimento==="IA"&&!t.ia_pausada_manual&&t.dados_coletados.anterior==="preservado"&&t.ia_resposta_retomada===ai.resposta);
  let failed=false;try{await controlarIaConversa(id!,true,async()=>{throw Error("Falha fictícia de interpretação");});}catch{failed=true;}t=await read();add("Falha da interpretação mantém conversa pausada",failed&&t.modo_atendimento==="HUMANO"&&t.ia_pausada_manual&&t.ia_resposta_retomada===null);
  failed=false;try{await controlarIaConversa(id!,true,async()=>{await controlarIaConversa(id!,false);return ai;});}catch{failed=true;}t=await read();add("Pausa durante análise invalida retomada atrasada",failed&&t.modo_atendimento==="HUMANO"&&t.ia_pausada_manual&&t.ia_resposta_retomada===null);
  failed=false;try{await controlarIaConversa(id!,true,async()=>{await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,direcao,tipo,texto) VALUES($1,'ENTRADA','TEXT','Mensagem fictícia durante análise')",[id]);return ai;});}catch{failed=true;}t=await read();add("Histórico alterado durante análise impede retomada",failed&&t.modo_atendimento==="HUMANO"&&t.ia_pausada_manual);
  const human=await controlarIaConversa(id!,true,async()=>({...ai,precisa_humano:true,motivo_humano:"Revisão fictícia"}));t=await read();add("Solicitação de humano não liga fluxo",human.ativo===false&&t.modo_atendimento==="HUMANO"&&t.ia_pausada_manual&&t.aguardando_humano);
  failed=false;try{await controlarIaConversa(crypto.randomUUID(),false);}catch{failed=true;}add("Conversa inexistente rejeitada",failed);
  await db.query("DELETE FROM whatsapp_threads WHERE id=$1 AND wa_id=$2",[id,wa]);add("Fixture própria e mensagens removidas",Number((await db.query("SELECT (SELECT count(*) FROM whatsapp_threads WHERE id=$1)+(SELECT count(*) FROM whatsapp_thread_mensagens WHERE thread_id=$1) n",[id])).rows[0].n)===0);
  return Response.json({ok:testes.every(x=>x.passou),total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Rotina real de controle e PostgreSQL com intérprete fictício injetado; não chama OpenAI ou Meta, não envia mensagens nem cria cliente/pedido. Pausa e mudanças concorrentes simuladas no histórico próprio; sem transporte externo em andamento."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,350),testes},{status:500});}finally{if(id)await db.query("DELETE FROM whatsapp_threads WHERE id=$1 AND wa_id=$2",[id,wa]);}
}
