import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 await ensureWhatsappInboxSchema();const {acao}=await request.json().catch(()=>({}));if(!["preparar","checkpoint","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const wa="HOMOLOG-UI60-"+session.userId,c=await db.connect();try{
  await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[wa]);
  const f=(await c.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  let t=(await c.query("SELECT * FROM whatsapp_threads WHERE wa_id=$1 FOR UPDATE",[wa])).rows[0];
  if(acao==="preparar"){
   if(!t){const customer=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('Cliente Ficticio UI60','Time Ficticio UI60',true) RETURNING id")).rows[0];t=(await c.query("INSERT INTO whatsapp_threads(wa_id,nome,cliente_id,modo_atendimento,ia_pausada_manual) VALUES($1,'TESTE IA UI60',$2,'HUMANO',true) RETURNING *",[wa,customer.id])).rows[0];
    const textos=["Meu nome é Joana Fictícia UI60 e o time é Time Ficticio UI60.","Quero orçamento de 20 camisas manga curta única face. Ainda não autorizei gerar o orçamento.",...Array.from({length:24},(_,i)=>"Nota fictícia de acompanhamento "+(i+1)+", sem alteração do pedido."),"Podemos continuar coletando os dados que faltam."];
    for(let i=0;i<textos.length;i++)await c.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,criado_em) VALUES($1,$2,'ENTRADA','TEXT',$3,now()+$4*interval '1 second')",[t.id,wa+"-"+i,textos[i],i]);
   }await c.query("COMMIT");return Response.json({ok:true,limite:"Abra TESTE IA UI60 no WhatsApp. Clique Ligar fluxo de IA, aguarde análise real das 27 mensagens e confira a próxima resposta preparada. Volte para checkpoint. Depois clique Desligar fluxo de IA, recarregue e verifique/limpe. OpenAI pode gerar cobrança; Chave Geral e envios permanecem desligados."});
  }
  if(!t)throw Error("Prepare primeiro a conversa fictícia");const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  if(acao==="checkpoint"){
   add("IA retomada somente na conversa fictícia",t.modo_atendimento==="IA"&&t.ia_pausada_manual===false);
   add("Histórico completo de 27 mensagens analisado",t.ia_historico_analisado===27);
   add("Nome informado antes das últimas vinte mensagens preservado",JSON.stringify(t.dados_coletados).toLowerCase().includes("joana"));
   add("Próxima resposta preparada sem mensagem externa",Boolean(t.ia_resposta_retomada)&&Number((await c.query("SELECT count(*) n FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='SAIDA'",[t.id])).rows[0].n)===0);
   const ok=testes.every(x=>x.passou);if(ok)await c.query("UPDATE whatsapp_threads SET dados_coletados=jsonb_set(COALESCE(dados_coletados,'{}'::jsonb),'{_homolog_ui60}', 'true'::jsonb) WHERE id=$1",[t.id]);await c.query("COMMIT");return Response.json({ok,total:4,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Checkpoint intermediário. Agora desligue o fluxo desta conversa e recarregue antes de verificar/limpar."});
  }
  add("Três automações globais desligadas",off);
  add("Retomada real validada no checkpoint",t.dados_coletados?._homolog_ui60===true);
  add("Botão desligar deixa modo humano e pausa manual",t.modo_atendimento==="HUMANO"&&t.ia_pausada_manual===true);
  add("Controle registra versões distintas de ligar e desligar",t.ia_controle_versao>=2);
  add("Nome e dados anteriores preservados após pausa",JSON.stringify(t.dados_coletados).toLowerCase().includes("joana"));
  const msgs=(await c.query("SELECT * FROM whatsapp_thread_mensagens WHERE thread_id=$1",[t.id])).rows;
  add("Vinte e sete mensagens originais sem resposta externa",msgs.length===27&&msgs.every(m=>m.direcao==="ENTRADA"&&String(m.meta_message_id).startsWith(wa+"-")));
  add("Nenhum orçamento, venda ou pagamento criado",t.processo_id===null&&Number((await c.query("SELECT count(*) n FROM processos WHERE cliente_id=$1",[t.cliente_id])).rows[0].n)===0);
  const customer=(await c.query("SELECT nome FROM clientes WHERE id=$1",[t.cliente_id])).rows[0];add("Cliente próprio fictício intacto",customer?.nome==="Cliente Ficticio UI60");
  if(!testes.every(x=>x.passou)){await c.query("ROLLBACK");return Response.json({ok:false,total:9,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Fixture preservada para investigar."});}
  await c.query("DELETE FROM whatsapp_thread_mensagens WHERE thread_id=$1",[t.id]);await c.query("DELETE FROM whatsapp_threads WHERE id=$1 AND wa_id=$2",[t.id,wa]);await c.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio UI60' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[t.cliente_id]);
  add("Conversa, histórico e cliente fictícios removidos",Number((await c.query("SELECT (SELECT count(*) FROM whatsapp_threads WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2) n",[t.id,t.cliente_id])).rows[0].n)===0);
  await c.query("COMMIT");return Response.json({ok:testes.every(x=>x.passou),total:9,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Nove verificações finais com botão real e OpenAI no checkpoint, 27 mensagens fictícias e limpeza. Retomada prepara contexto/resposta; não envia mensagens nem executa operações comerciais. Não analisa visualmente anexos antigos; históricos muito extensos falham mantendo pausa."});
 }catch(e){await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,350)},{status:500});}finally{c.release();}
}
