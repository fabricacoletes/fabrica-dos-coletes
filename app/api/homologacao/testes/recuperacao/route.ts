import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {reconciliarWhatsappOperacao} from "@/lib/whatsapp-reconcile";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Homologação isolada obrigatória"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 let client:any=null,aberta=false;
 try{
  await iniciarHomologacao();
  const conf=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=conf?.automacao_ativa===false&&conf?.fluxo_ia_ativo===false&&conf?.followups_ativos===false;
  testes.push({nome:"Chaves gerais permanecem desligadas",passou:off});
  if(!off)throw Error("Automação ligada — teste bloqueado");
  const recon=await reconciliarWhatsappOperacao({force:true,maxMidias:1});
  testes.push({nome:"Reconciliação real interrompida pela Chave Geral",passou:recon?.ignorado==="chave_geral_desativada"&&("threads" in recon ? recon.threads===0 : false)&&("midiasRevisadas" in recon ? recon.midiasRevisadas===0 : false)});
  client=await db.connect();await client.query("BEGIN");aberta=true;
  const tag="RECOVERY-"+crypto.randomUUID();
  const t=(await client.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ativo) VALUES($1,'CLIENTE FICTICIO RECOVERY','IA',true) RETURNING id",[tag])).rows[0];
  const insert=async(key:string,text:string)=>client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status) VALUES($1,$2,'ENTRADA','TEXT',$3,'RECEBIDA') ON CONFLICT(meta_message_id) DO NOTHING RETURNING id",[t.id,tag+key,text]);
  const a=await insert("-A","Mensagem original");
  testes.push({nome:"Mensagem original salva antes de falha",passou:a.rowCount===1});
  await client.query("SAVEPOINT tentativa");
  let falhou=false;
  try{
   await client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status) VALUES($1,$2,'ENTRADA','TEXT',$3,'RECEBIDA')",[t.id,tag+"-A","Duplicata sem tratamento"]);
  }catch{falhou=true;await client.query("ROLLBACK TO SAVEPOINT tentativa");}
  testes.push({nome:"Falha SQL simulada foi detectada",passou:falhou});
  const still=(await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1",[t.id])).rows[0].n;
  testes.push({nome:"Mensagem original preservada após falha",passou:still===1});
  const retry=await insert("-A","Mensagem original");
  testes.push({nome:"Retentativa idempotente não duplica",passou:retry.rowCount===0});
  const b=await insert("-B","Mensagem seguinte após falha");
  testes.push({nome:"Banco aceita mensagem posterior à falha",passou:b.rowCount===1});
  const pending=(await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND status='RECEBIDA' AND direcao='ENTRADA'",[t.id])).rows[0].n;
  testes.push({nome:"Duas mensagens pendentes permanecem consultáveis",passou:pending===2});
  const outbound=(await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[t.id])).rows[0].n;
  testes.push({nome:"Simulação não cria mensagens de saída",passou:outbound===0});
  await client.query("ROLLBACK");aberta=false;
  const missing=(await db.query("SELECT count(*)::int n FROM whatsapp_threads WHERE id=$1",[t.id])).rows[0].n;
  testes.push({nome:"Rollback limpa conversa e mensagens fictícias",passou:missing===0});
  return Response.json({ok:testes.length===10&&testes.every(x=>x.passou),total:10,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Verifica guarda real do reconciliador com Chave Geral desligada; simula erro SQL, savepoint, retentativa e recuperação no PostgreSQL isolado. Não reinicia serviços nem executa Meta, HTTP webhook, IA ou worker real."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:10,aprovados:testes.filter(x=>x.passou).length,testes,erro:String(e?.message||e).slice(0,350)},{status:500});}
 finally{if(aberta&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}
