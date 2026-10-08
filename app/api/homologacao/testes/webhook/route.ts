import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 let client:any=null,aberta=false;
 const testes:Array<{nome:string;passou:boolean}>=[];
 try{
  await iniciarHomologacao();
  client=await db.connect();await client.query("BEGIN");aberta=true;
  const id="FICTICIO-"+Date.now().toString()+"-"+Math.random().toString(16).slice(2);
  const thr=await client.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ativo) VALUES($1,'WEBHOOK FICTÍCIO','IA',true) RETURNING id",[id]);
  const threadId=thr.rows[0].id;
  // Mesma instrução de INSERT + ON CONFLICT do webhook produtivo,
  // apenas com identificadores que NÃO pertencem à Meta.
  async function inserir(msgId:string,texto:string,criadoEm?:string){
   return client.query(`INSERT INTO whatsapp_thread_mensagens
    (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json,criado_em)
    VALUES($1,$2,'ENTRADA','TEXT',$3,'RECEBIDA',$4,COALESCE($5::timestamptz,now()))
    ON CONFLICT(meta_message_id) DO NOTHING RETURNING id`,
    [threadId,msgId,texto,{origem:"LABORATORIO_SEM_META"},criadoEm||null]);
  }
  const a=await inserir(id+"-A","Quero orçamento");
  testes.push({nome:"Webhook fictício cria mensagem recebida",passou:a.rowCount===1});
  const repetida=await inserir(id+"-A","Quero orçamento");
  testes.push({nome:"Duplicata com mesmo ID Meta não é inserida",passou:repetida.rowCount===0});
  const b=await inserir(id+"-B","20 camisas","2026-10-08T11:00:00-03:00");
  testes.push({nome:"Segunda mensagem independente é registrada",passou:b.rowCount===1});
  const c=await inserir(id+"-C","Sou responsável","2026-10-08T10:00:00-03:00");
  testes.push({nome:"Mensagem atrasada entra sem perder as outras",passou:c.rowCount===1});
  const conta=await client.query("SELECT count(*)::int AS n FROM whatsapp_thread_mensagens WHERE thread_id=$1",[threadId]);
  testes.push({nome:"Duas mensagens extras e nenhuma duplicação",passou:conta.rows[0]?.n===3});
  const ordenada=await client.query("SELECT meta_message_id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND meta_message_id=ANY($2::text[]) ORDER BY criado_em ASC",[threadId,[id+"-B",id+"-C"]]);
  testes.push({nome:"Ordenação por carimbo temporal preservada",passou:ordenada.rows[0]?.meta_message_id===id+"-C"});
  const cfg=await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  const flags=cfg.rows[0]||{};
  testes.push({nome:"Chave Geral desligada em banco",passou:flags.automacao_ativa===false});
  testes.push({nome:"Fluxo da IA desligado em banco",passou:flags.fluxo_ia_ativo===false});
  testes.push({nome:"Follow-ups desligados em banco",passou:flags.followups_ativos===false});
  const status=await client.query("SELECT count(*)::int AS n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[threadId]);
  testes.push({nome:"Nenhuma mensagem de saída criada",passou:status.rows[0]?.n===0});
  await client.query("ROLLBACK");aberta=false;
  const sobrou=await db.query("SELECT count(*)::int AS n FROM whatsapp_threads WHERE id=$1",[threadId]);
  testes.push({nome:"ROLLBACK remove integralmente conversa e mensagens fictícias",passou:sobrou.rows[0]?.n===0});
  return Response.json({ok:true,tipo:"webhook_eventos_bd_sandbox",total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,
    semMeta:true,semOpenAi:true,semEnvio:true,transacaoRollback:true,
    limite:"Usa a instrução real de deduplicação do webhook com payloads fictícios em transação revertida. Não chama POST /webhook nem as rotinas de automação."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e),testes},{status:500});}
 finally{if(aberta&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}
