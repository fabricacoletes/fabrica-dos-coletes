import {db} from "@/lib/db";
import {getSession} from "@/lib/auth";
import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({erro:"Ambiente isolado obrigatório"},{status:403});
 await ensureWhatsappInboxSchema();const {acao}=await request.json().catch(()=>({}));if(!["preparar","verificar"].includes(acao))return Response.json({erro:"Ação inválida"},{status:400});
 const keys=["HOMOLOG-UI62-"+session.userId+"-A","HOMOLOG-UI62-"+session.userId+"-B"];const c=await db.connect();try{
 await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[keys[0]]);
 const f=(await c.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];if(f?.automacao_ativa!==false||f?.fluxo_ia_ativo!==false||f?.followups_ativos!==false)throw Error("Mantenha automações desligadas");
 if(acao==="preparar"){
 for(let i=0;i<2;i++){const exists=await c.query("SELECT id FROM whatsapp_threads WHERE wa_id=$1",[keys[i]]);if(!exists.rowCount){const t=(await c.query("INSERT INTO whatsapp_threads(wa_id,nome,modo_atendimento,ia_pausada_manual) VALUES($1,$2,'IA',false) RETURNING id",[keys[i],"TESTE IA UI62 "+(i?"B":"A")])).rows[0];await c.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT',$3)",[t.id,keys[i]+"-mensagem","Conversa fictícia UI62 "+(i?"B":"A")]);}}
 await c.query("COMMIT");return Response.json({ok:true,limite:"Abra TESTE IA UI62 A no WhatsApp. Clique Desligar fluxo de IA e, durante atraso fictício de cinco segundos da resposta HTTP, abra TESTE IA UI62 B. Depois da resposta, B deve continuar selecionada e com IA ligada. Não envie mensagens. Verifique/limpe aqui."});
 }
 const rows=(await c.query("SELECT * FROM whatsapp_threads WHERE wa_id=ANY($1) ORDER BY wa_id FOR UPDATE",[keys])).rows;const a=rows.find(t=>t.wa_id===keys[0]),b=rows.find(t=>t.wa_id===keys[1]);if(!a||!b)throw Error("Prepare primeiro A e B");const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 add("Três automações globais desligadas",true);
 add("A pausada pelo botão real",a.modo_atendimento==="HUMANO"&&a.ia_pausada_manual);
 add("B mantém IA sem pausa indevida",b.modo_atendimento==="IA"&&b.ia_pausada_manual===false);
 add("Versão alterada somente em A",a.ia_controle_versao===1&&b.ia_controle_versao===0);
 const msgs=(await c.query("SELECT * FROM whatsapp_thread_mensagens WHERE thread_id=ANY($1::uuid[])",[[a.id,b.id]])).rows;
 add("Duas mensagens fictícias intactas e nenhuma saída",msgs.length===2&&msgs.every(m=>m.direcao==="ENTRADA"&&keys.some(k=>m.meta_message_id===k+"-mensagem")));
 add("Nenhum cliente ou pedido vinculado",rows.every(t=>!t.cliente_id&&!t.processo_id&&!t.ia_resposta_retomada));
 if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");return Response.json({ok:false,total:7,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada"});}
 await c.query("DELETE FROM whatsapp_threads WHERE wa_id=ANY($1)",[keys]);add("Duas conversas e mensagens próprias removidas",Number((await c.query("SELECT (SELECT count(*) FROM whatsapp_threads WHERE wa_id=ANY($1))+(SELECT count(*) FROM whatsapp_thread_mensagens WHERE thread_id=ANY($2::uuid[])) n",[keys,[a.id,b.id]])).rows[0].n)===0);
 await c.query("COMMIT");return Response.json({ok:testes.every(t=>t.passou),total:7,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Sete verificações de banco após troca A→B observada no navegador, com atraso HTTP de cinco segundos apenas na fixture A. Não chama OpenAI, não envia WhatsApp nem cria cliente/pedido; cleanup próprio."});
 }catch(e){await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{c.release();}
}