import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 let client:any=null,aberta=false;
 try{
  await iniciarHomologacao();
  client=await db.connect();await client.query("BEGIN");aberta=true;
  const flags=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const desligadas=flags?.automacao_ativa===false&&flags?.fluxo_ia_ativo===false&&flags?.followups_ativos===false;
  testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:desligadas});
  if(!desligadas)throw Error("Automação ligada; bloqueio preventivo");
  const tag="WPP-PIPELINE-LAB-"+crypto.randomUUID();
  const thread=(await client.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ativo) VALUES($1,'CONTATO FICTICIO','IA',true) RETURNING id",[tag])).rows[0];
  const add=async(id:string,txt:string,date:string)=>client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status,criado_em) VALUES($1,$2,'ENTRADA','TEXT',$3,'RECEBIDA',$4::timestamptz) ON CONFLICT(meta_message_id) DO NOTHING RETURNING id",[thread.id,id,txt,date]);
  const d1=await add(tag+"A","Quero um orçamento","2026-10-08T09:00:00-03:00");
  testes.push({nome:"Primeiro evento salvo",passou:d1.rowCount===1});
  const dup=await add(tag+"A","Quero um orçamento","2026-10-08T09:00:00-03:00");
  testes.push({nome:"Reentrega do webhook não duplica mensagem",passou:dup.rowCount===0});
  const d2=await add(tag+"C","São 20 camisas","2026-10-08T09:00:04-03:00");
  const d3=await add(tag+"B","Sou Ana","2026-10-08T09:00:02-03:00");
  testes.push({nome:"Mensagens fragmentadas e atrasadas preservadas",passou:d2.rowCount===1&&d3.rowCount===1});
  const recebidas=await client.query("SELECT meta_message_id,texto FROM whatsapp_thread_mensagens WHERE thread_id=$1 ORDER BY criado_em,meta_message_id",[thread.id]);
  testes.push({nome:"Agrupamento lógico em ordem cronológica",passou:recebidas.rows.map((x:any)=>x.texto).join(" | ")==="Quero um orçamento | Sou Ana | São 20 camisas"});
  testes.push({nome:"Três entradas únicas",passou:recebidas.rows.length===3});
  const atual=await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[thread.id]);
  testes.push({nome:"Nenhum envio externo nem mensagem de saída",passou:atual.rows[0]?.n===0});
  const rejeita=verificarAutorizacaoGeracao([{role:"assistant",content:"São 20 camisas, certo?"}],"Sim");
  testes.push({nome:"Confirmação apenas de quantidade não libera orçamento",passou:!rejeita.permitido});
  const aprova=verificarAutorizacaoGeracao([{role:"assistant",content:"Posso gerar seu orçamento com esses dados?"}],"Sim, pode gerar");
  testes.push({nome:"Aceite explícito após resumo permite geração",passou:aprova.permitido});
  const negativa=verificarAutorizacaoGeracao([{role:"assistant",content:"Posso gerar seu orçamento com esses dados?"}],"Não, quero alterar");
  testes.push({nome:"Negativa ou alteração bloqueia geração",passou:!negativa.permitido});
  await client.query("ROLLBACK");aberta=false;
  const sobrou=(await db.query("SELECT count(*)::int n FROM whatsapp_threads WHERE id=$1",[thread.id])).rows[0]?.n;
  testes.push({nome:"Rollback apaga integralmente os registros fictícios",passou:sobrou===0});
  return Response.json({ok:testes.length===11&&testes.every(x=>x.passou),total:11,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Valida SQL de entrada e deduplicação, ordenação lógica e autorização determinística em transação revertida. NÃO chama webhook HTTP real, WhatsApp, IA real, workers nem recuperação de serviço."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e).slice(0,250),total:11,aprovados:testes.filter(x=>x.passou).length,testes},{status:500});}
 finally{if(aberta&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}
