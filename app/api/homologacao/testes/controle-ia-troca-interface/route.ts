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
 for(let i=0;i<2;i++){
 const suffix=i?"B":"A",name="Cliente Ficticio UI62 "+suffix;
 let t=(await c.query("SELECT * FROM whatsapp_threads WHERE wa_id=$1 FOR UPDATE",[keys[i]])).rows[0];
 if(t?.processo_id)throw Error("Fixture vinculada a pedido; revisão necessária");
 let customer=t?.cliente_id?(await c.query("SELECT id,nome FROM clientes WHERE id=$1",[t.cliente_id])).rows[0]:null;
 if(!customer||customer.nome!==name){
  if(customer&&customer.nome==="Teste Ia UI62 "+suffix){const changed=await c.query("UPDATE clientes SET nome=$2,equipe_empresa=$3 WHERE id=$1 AND nome=$4 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1) RETURNING id,nome",[customer.id,name,"Time Ficticio UI62 "+suffix,customer.nome]);customer=changed.rows[0];}
  else customer=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES($1,$2,true) RETURNING id,nome",[name,"Time Ficticio UI62 "+suffix])).rows[0];
 }
 if(!customer)throw Error("Cliente fictício não pôde ser isolado");
 if(!t){t=(await c.query("INSERT INTO whatsapp_threads(wa_id,nome,cliente_id,modo_atendimento,ia_pausada_manual) VALUES($1,$2,$3,'IA',false) RETURNING id",[keys[i],"TESTE IA UI62 "+suffix,customer.id])).rows[0];await c.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT',$3)",[t.id,keys[i]+"-mensagem","Conversa fictícia UI62 "+suffix]);}
 else await c.query("UPDATE whatsapp_threads SET cliente_id=$2,modo_atendimento='IA',ia_pausada_manual=false,ia_controle_versao=0 WHERE id=$1",[t.id,customer.id]);
 }

 await c.query("COMMIT");return Response.json({ok:true,limite:"Abra TESTE IA UI62 A no WhatsApp. Clique Desligar fluxo de IA e, durante atraso fictício de cinco segundos da resposta HTTP, abra TESTE IA UI62 B. Depois da resposta, B deve continuar selecionada e com IA ligada. Não envie mensagens. Verifique/limpe aqui."});
 }
 const rows=(await c.query("SELECT * FROM whatsapp_threads WHERE wa_id=ANY($1) ORDER BY wa_id FOR UPDATE",[keys])).rows;const a=rows.find(t=>t.wa_id===keys[0]),b=rows.find(t=>t.wa_id===keys[1]);if(!a||!b)throw Error("Prepare primeiro A e B");const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 add("Três automações globais desligadas",true);
 add("A pausada pelo botão real",a.modo_atendimento==="HUMANO"&&a.ia_pausada_manual);
 add("B mantém IA sem pausa indevida",b.modo_atendimento==="IA"&&b.ia_pausada_manual===false);
 add("Versão alterada somente em A",a.ia_controle_versao===1&&b.ia_controle_versao===0);
 const msgs=(await c.query("SELECT * FROM whatsapp_thread_mensagens WHERE thread_id=ANY($1::uuid[])",[[a.id,b.id]])).rows;
 add("Duas mensagens fictícias intactas e nenhuma saída",msgs.length===2&&msgs.every(m=>m.direcao==="ENTRADA"&&keys.some(k=>m.meta_message_id===k+"-mensagem")));
 const customers=(await c.query("SELECT id,nome FROM clientes WHERE id=ANY($1::uuid[])",[[a.cliente_id,b.cliente_id]])).rows;
 add("Clientes fictícios distintos sem pedido vinculado",a.cliente_id!==b.cliente_id&&customers.length===2&&customers.every(x=>["Cliente Ficticio UI62 A","Cliente Ficticio UI62 B"].includes(x.nome))&&rows.every(t=>!t.processo_id&&!t.ia_resposta_retomada));
 if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");return Response.json({ok:false,total:7,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada"});}
 await c.query("DELETE FROM whatsapp_threads WHERE wa_id=ANY($1)",[keys]);
 await c.query("DELETE FROM clientes WHERE id=ANY($1::uuid[]) AND nome=ANY($2) AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=clientes.id) AND NOT EXISTS(SELECT 1 FROM whatsapp_threads WHERE cliente_id=clientes.id)",[[a.cliente_id,b.cliente_id],["Cliente Ficticio UI62 A","Cliente Ficticio UI62 B"]]);
 add("Conversas, mensagens e clientes próprios removidos",Number((await c.query("SELECT (SELECT count(*) FROM whatsapp_threads WHERE wa_id=ANY($1))+(SELECT count(*) FROM whatsapp_thread_mensagens WHERE thread_id=ANY($2::uuid[]))+(SELECT count(*) FROM clientes WHERE id=ANY($3::uuid[])) n",[keys,[a.id,b.id],[a.cliente_id,b.cliente_id]])).rows[0].n)===0);
 await c.query("COMMIT");return Response.json({ok:testes.every(t=>t.passou),total:7,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Sete verificações de banco após troca A→B observada no navegador, com atraso HTTP de cinco segundos apenas na fixture A. Não chama OpenAI, não envia WhatsApp nem cria pedido; clientes fictícios distintos e cleanup próprio."});
 }catch(e){await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{c.release();}
}