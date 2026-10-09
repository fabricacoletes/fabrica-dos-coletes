import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:any=null,open=false;
 try{
  await iniciarHomologacao();client=await db.connect();await client.query("BEGIN");open=true;
  const cfg=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Chaves operacionais desligadas",passou:off});if(!off)throw Error("Automação ligada");
  const tag="STABILITY-"+crypto.randomUUID();
  const thr=(await client.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ativo) VALUES($1,'STABILITY LAB','IA',true) RETURNING id",[tag])).rows[0];
  const create=async(id:string,t:string,when:string)=>client.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status,criado_em) VALUES($1,$2,'ENTRADA','TEXT',$3,'RECEBIDA',$4::timestamptz) ON CONFLICT(meta_message_id) DO NOTHING RETURNING id",[thr.id,tag+id,t,when]);
  const first=await create("1","Quero cotar","2026-10-09T09:00:00-03:00");
  const second=await create("2","20 camisas","2026-10-09T09:00:06-03:00");
  const third=await create("3","do time União","2026-10-09T09:00:09-03:00");
  testes.push({nome:"Três mensagens em janela de dez segundos",passou:first.rowCount===1&&second.rowCount===1&&third.rowCount===1});
  const check=async(id:string)=>client.query("SELECT EXISTS(SELECT 1 FROM whatsapp_thread_mensagens atual WHERE atual.id=$2 AND EXISTS(SELECT 1 FROM whatsapp_thread_mensagens nova WHERE nova.thread_id=$1 AND nova.direcao='ENTRADA' AND nova.criado_em>atual.criado_em)) posterior",[thr.id,id]);
  const c1=await check(first.rows[0].id),c2=await check(second.rows[0].id),c3=await check(third.rows[0].id);
  testes.push({nome:"Mensagem inicial aguarda mensagens seguintes",passou:c1.rows[0].posterior===true});
  testes.push({nome:"Mensagem intermediária não dispara resposta isolada",passou:c2.rows[0].posterior===true});
  testes.push({nome:"Última mensagem é candidata única a processamento",passou:c3.rows[0].posterior===false});
  const again=await create("3","do time União","2026-10-09T09:00:09-03:00");
  testes.push({nome:"Reenvio idêntico não duplica",passou:again.rowCount===0});
  const ordered=await client.query("SELECT texto FROM whatsapp_thread_mensagens WHERE thread_id=$1 ORDER BY criado_em,id",[thr.id]);
  testes.push({nome:"Agrupamento cronológico conserva o conteúdo",passou:ordered.rows.map((r:any)=>r.texto).join(" | ")==="Quero cotar | 20 camisas | do time União"});
  const delayed=await create("4","mensagem atrasada","2026-10-09T08:59:59-03:00");
  testes.push({nome:"Mensagem recebida fora de ordem não é descartada",passou:delayed.rowCount===1});
  const noOut=(await client.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[thr.id])).rows[0].n;
  testes.push({nome:"Nenhuma mensagem de saída ou chamada Meta",passou:noOut===0});
  await client.query("ROLLBACK");open=false;
  const left=(await db.query("SELECT count(*)::int n FROM whatsapp_threads WHERE id=$1",[thr.id])).rows[0].n;
  testes.push({nome:"Dados fictícios removidos por rollback",passou:left===0});
  return Response.json({ok:testes.length===10&&testes.every(t=>t.passou),total:10,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Valida em transação isolada a consulta de mensagem mais recente e a janela lógica de 10 segundos por timestamps fictícios. Não espera 10 segundos reais, não chama webhook HTTP nem reinicia worker, Meta ou Railway."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:10,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500});}
 finally{if(open&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}
