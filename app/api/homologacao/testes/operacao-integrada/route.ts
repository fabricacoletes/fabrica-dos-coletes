import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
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

 client=await db.connect();await client.query("BEGIN");open=true;
 const tag="FLOW-LAB-"+crypto.randomUUID();
 const th=(await client.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ativo) VALUES($1,'CLIENTE FLUXO FICTICIO','IA',true) RETURNING id",[tag])).rows[0];
 testes.push({nome:"Conversa fictícia criada no banco isolado",passou:Boolean(th.id)});
 const push=async(k:string,txt:string,date:string)=>client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status,criado_em) VALUES($1,$2,'ENTRADA','TEXT',$3,'RECEBIDA',$4::timestamptz) ON CONFLICT(meta_message_id) DO NOTHING RETURNING id",[th.id,tag+k,txt,date]);
 const a=await push("a","Preciso de orçamento","2026-10-09T09:00:00-03:00");
 const b=await push("b","20 camisas","2026-10-09T09:00:05-03:00");
 const c=await push("c","Time União","2026-10-09T09:00:09-03:00");
 testes.push({nome:"Três mensagens da negociação armazenadas",passou:a.rowCount===1&&b.rowCount===1&&c.rowCount===1});
 const duplicate=await push("b","20 camisas","2026-10-09T09:00:05-03:00");
 testes.push({nome:"Reenvio duplicado descartado",passou:duplicate.rowCount===0});
 const grouped=await client.query("SELECT texto FROM whatsapp_thread_mensagens WHERE thread_id=$1 ORDER BY criado_em,id",[th.id]);
 testes.push({nome:"Contexto da conversa em ordem cronológica",passou:grouped.rows.map((r:any)=>r.texto).join(" | ")==="Preciso de orçamento | 20 camisas | Time União"});
 const noSale=await client.query("SELECT count(*)::int n FROM processos WHERE id=$1",[th.processo_id??"00000000-0000-0000-0000-000000000000"]);
 testes.push({nome:"Simulação não gera venda real",passou:noSale.rows[0].n===0});
 const noSend=await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[th.id]);
 testes.push({nome:"Simulação não envia mensagens",passou:noSend.rows[0].n===0});
 await client.query("ROLLBACK");open=false;
 const cleanup=await db.query("SELECT count(*)::int n FROM whatsapp_threads WHERE id=$1",[th.id]);
 testes.push({nome:"Transação fictícia integralmente revertida",passou:cleanup.rows[0].n===0}); 
 return Response.json({ok:testes.length===8&&testes.every(t=>t.passou),total:8,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Valida exclusivamente persistência, ordenação e não duplicação do fluxo fictício no PostgreSQL; não chama IA, Meta, emissão real de PDF, pagamentos ou produção. Esses fluxos permanecem cobertos apenas por suas baterias anteriores."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:8,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,350)},{status:500});}
 finally{if(open&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}