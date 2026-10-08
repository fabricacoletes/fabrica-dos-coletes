import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {executarCicloSimulado,type EstadoFollowup,type FollowupSimulado} from "@/lib/whatsapp-followups-simulation";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const testes:Array<{nome:string;passou:boolean}>=[];
 let client:any=null,aberta=false;
 try{
  await iniciarHomologacao();
  const cfg:FollowupSimulado[]=[
   {id:"orcamento-24h",contexto:"ORCAMENTO",horas:24,ativo:true,texto:"Lembrete de teste 24h"},
   {id:"orcamento-72h",contexto:"ORCAMENTO",horas:72,ativo:true,texto:"Lembrete de teste 72h"}];
  const base:EstadoFollowup={idadeHoras:24,contexto:"ORCAMENTO",respondeu:false,modoIA:true,ativo:true,aguardandoHumano:false,concluido:false,chaveGeral:true,fluxoAtivo:true,followupsAtivos:true,enviosAnteriores:[]};
  const primeiro=executarCicloSimulado(base,cfg);
  testes.push({nome:"Relógio 24h escolhe primeiro lembrete",passou:primeiro.proximo==="orcamento-24h"});
  const segundo=executarCicloSimulado({...primeiro.novoEstado,idadeHoras:72},cfg);
  testes.push({nome:"Relógio 72h escolhe segundo lembrete após o primeiro",passou:segundo.proximo==="orcamento-72h"});
  const terceiro=executarCicloSimulado({...segundo.novoEstado,idadeHoras:96},cfg);
  testes.push({nome:"Após dois envios não há terceiro",passou:terceiro.proximo===null});
  testes.push({nome:"Aos 23h não dispara",passou:executarCicloSimulado({...base,idadeHoras:23},cfg).proximo===null});
  testes.push({nome:"Resposta antes de 24h cancela",passou:executarCicloSimulado({...base,respondeu:true},cfg).proximo===null});
  testes.push({nome:"Resposta após 24h cancela 72h",passou:executarCicloSimulado({...primeiro.novoEstado,idadeHoras:72,respondeu:true},cfg).proximo===null});
  testes.push({nome:"Chave Geral desligada bloqueia",passou:executarCicloSimulado({...base,chaveGeral:false},cfg).proximo===null});
  testes.push({nome:"Atendimento humano bloqueia",passou:executarCicloSimulado({...base,aguardandoHumano:true},cfg).proximo===null});
  client=await db.connect();await client.query("BEGIN");aberta=true;
  const id="FOLLOWUP-LAB-"+Date.now()+"-"+Math.random().toString(16).slice(2);
  const t=await client.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento) VALUES($1,'FOLLOWUP SIMULADO','IA') RETURNING id",[id]);
  const threadId=t.rows[0].id;
  const b=await client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,criado_em) VALUES($1,$2,'SAIDA','TEXT','Aguardando orçamento',now()-interval '73 hours') RETURNING id",[threadId,id+"-BASE"]);
  const baseId=b.rows[0].id;
  const envio=async(fid:string)=>client.query(`INSERT INTO whatsapp_followup_envios(thread_id,followup_id,base_message_id)
   VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`,[threadId,fid,baseId]);
  const a=await envio("orcamento-24h");
  testes.push({nome:"Reserva única 24h é gravada no banco isolado",passou:a.rowCount===1});
  const duplicada=await envio("orcamento-24h");
  testes.push({nome:"Segunda reserva 24h é rejeitada pelo índice único",passou:duplicada.rowCount===0});
  const v=await client.query("SELECT mensagem_id FROM whatsapp_followup_envios WHERE thread_id=$1 AND followup_id='orcamento-24h'",[threadId]);
  testes.push({nome:"Reserva sem confirmação permanece pendente para conferência",passou:v.rowCount===1&&v.rows[0].mensagem_id===null});
  // Apenas teste de lógica SQL de elegibilidade; nenhum cron ou Meta é acionado.
  const entrada=await client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT','Cliente respondeu') RETURNING id",[threadId,id+"-RESP"]);
  const respondeu=await client.query(`SELECT EXISTS(SELECT 1 FROM whatsapp_thread_mensagens m
   WHERE m.thread_id=$1 AND m.direcao='ENTRADA'
   AND m.criado_em>(SELECT criado_em FROM whatsapp_thread_mensagens WHERE id=$2)) AS tem_resposta`,[threadId,baseId]);
  testes.push({nome:"SQL identifica resposta posterior à mensagem-base",passou:entrada.rowCount===1&&respondeu.rows[0]?.tem_resposta===true});
  const pendente=await client.query("SELECT count(*)::int AS n FROM whatsapp_followup_envios WHERE thread_id=$1 AND mensagem_id IS NULL",[threadId]);
  testes.push({nome:"Envio incerto permanece rastreável sem segundo disparo",passou:pendente.rows[0]?.n===1});
  const keys=await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  testes.push({nome:"Chaves reais do banco permanecem desligadas",passou:keys.rows[0]?.automacao_ativa===false&&keys.rows[0]?.fluxo_ia_ativo===false&&keys.rows[0]?.followups_ativos===false});
  const saida=await client.query("SELECT count(*)::int AS n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA' AND texto<>'Aguardando orçamento'",[threadId]);
  testes.push({nome:"Nenhum lembrete de WhatsApp foi enviado ou armazenado",passou:saida.rows[0]?.n===0});
  await client.query("ROLLBACK");aberta=false;
  const sobra=await db.query("SELECT count(*)::int AS n FROM whatsapp_threads WHERE id=$1",[threadId]);
  testes.push({nome:"Rollback exclui conversa e reservas de teste",passou:sobra.rows[0]?.n===0});
  return Response.json({ok:true,tipo:"followups_integracao_isolada",total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,
   semEnvios:true,semCron:true,transacaoRollback:true,
   limite:"Exercita relógio simulado, índices SQL, resposta e reservas no PostgreSQL isolado. Não executa worker/cron real nem API Meta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e),testes},{status:500});}
 finally{if(aberta&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}
