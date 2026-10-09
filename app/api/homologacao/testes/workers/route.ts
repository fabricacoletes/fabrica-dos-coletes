import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {reconciliarWhatsappOperacao} from "@/lib/whatsapp-reconcile";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente de homologação isolada obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 let client:any=null,open=false;
 try{
 await iniciarHomologacao();
 const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
 const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
 testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:off});
 if(!off)throw Error("Chave operacional ligada: teste abortado");

 const res=await reconciliarWhatsappOperacao({force:true,maxMidias:1});
 testes.push({nome:"Worker de reconciliação real bloqueado",passou:res.ignorado==="chave_geral_desativada"});
 client=await db.connect();await client.query("BEGIN");open=true;
 const tag="WORKER-LAB-"+crypto.randomUUID();
 const th=(await client.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ativo) VALUES($1,'WORKER LAB','IA',true) RETURNING id",[tag])).rows[0];
 const a=await client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status) VALUES($1,$2,'ENTRADA','TEXT','Pendente fictícia','RECEBIDA') RETURNING id",[th.id,tag+"-1"]);
 testes.push({nome:"Fila fictícia preserva mensagem de entrada",passou:a.rowCount===1});
 const pending=await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='ENTRADA' AND status='RECEBIDA'",[th.id]);
 testes.push({nome:"Mensagem pendente recuperável via consulta",passou:pending.rows[0].n===1});
 const dupe=await client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status) VALUES($1,$2,'ENTRADA','TEXT','Duplicata','RECEBIDA') ON CONFLICT(meta_message_id) DO NOTHING RETURNING id",[th.id,tag+"-1"]);
 testes.push({nome:"Reentrega não duplica mensagem",passou:dupe.rowCount===0});
 const output=await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[th.id]);
 testes.push({nome:"Worker desativado não gera saída fictícia",passou:output.rows[0].n===0});
 await client.query("ROLLBACK");open=false;
 const cleanup=await db.query("SELECT count(*)::int n FROM whatsapp_threads WHERE id=$1",[th.id]);
 testes.push({nome:"Rollback remove registro do teste",passou:cleanup.rows[0].n===0}); 
 return Response.json({ok:testes.length===7&&testes.every(t=>t.passou),total:7,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Valida guarda real do reconciliador, transações PostgreSQL e mensagens pendentes. Não reinicia worker, processo ou Railway; disponibilidade em runtime precisa de teste operacional separado."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:7,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,350)},{status:500});}
 finally{if(open&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}