import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {processarMensagemIA,openAiConfigured} from "@/lib/whatsapp-ai";
import {garantirClienteWhatsapp,criarOuAtualizarOrcamentoWhatsapp} from "@/lib/whatsapp-customer-flow";
import {renderizarOrcamentoPdf} from "@/lib/orcamento-pdf-renderer";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
export const runtime="nodejs";export const dynamic="force-dynamic";export const maxDuration=300;
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Somente homologação isolada"},{status:403});
 if(!openAiConfigured())return Response.json({ok:false,erro:"OpenAI não configurada"},{status:400});
 const testes:{nome:string;passou:boolean;detalhe?:string}[]=[];
 let clienteId:string|null=null,threadId:string|null=null,processoId:string|null=null;
 try{
  await iniciarHomologacao();
  const flags=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  if(!flags||flags.automacao_ativa!==false||flags.fluxo_ia_ativo!==false||flags.followups_ativos!==false)throw Error("Chaves de automação ligadas; teste bloqueado");
  testes.push({nome:"Três chaves continuam desligadas",passou:true});
  const produto=(await db.query("SELECT codigo,nome,preco FROM produtos WHERE codigo='TEST-9001' AND ativo=true LIMIT 1")).rows[0];
  if(!produto)throw Error("Produto fictício ausente");
  const wa="000000"+Date.now()+Math.floor(Math.random()*100000);
  const cliente=await garantirClienteWhatsapp({waId:wa,nome:"ANA TESTE HOMOLOGACAO"});clienteId=String(cliente.id);
  const tag="AI-ERP-LAB-"+crypto.randomUUID();
  const t=await db.query("INSERT INTO whatsapp_threads(wa_id,nome,cliente_id,modo_atendimento,dados_coletados) VALUES($1,'ANA TESTE HOMOLOGACAO',$2,'IA','{}'::jsonb) RETURNING id",[tag,clienteId]);threadId=String(t.rows[0].id);
  const mensagem="Meu nome é Ana Teste Homologação, do time União de Teste. Quero um orçamento de 20 "+produto.nome+".";
  await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT',$3)",[threadId,tag+"-1",mensagem]);
  const primeira=await processarMensagemIA(threadId,mensagem);
  testes.push({nome:"OpenAI reconhece intenção comercial",passou:primeira?.solicitou_orcamento===true});
  const dados=primeira?.dados_coletados||{};
  testes.push({nome:"OpenAI devolve dados de orçamento",passou:Array.isArray((dados as any).itens_orcamento)&&((dados as any).itens_orcamento.length>0),detalhe:"itens="+(Array.isArray((dados as any).itens_orcamento)?(dados as any).itens_orcamento.length:0)});
  testes.push({nome:"Sem aceite inicial não confirma",passou:primeira?.orcamento_confirmado!==true});
  if(!primeira)throw Error("OpenAI retornou vazio");
  await db.query("UPDATE whatsapp_threads SET dados_coletados=$2::jsonb,resumo_ia=$3 WHERE id=$1",[threadId,JSON.stringify(dados),primeira.resumo||""]);
  if(primeira.resposta)await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'SAIDA','TEXT',$3)",[threadId,tag+"-R1",primeira.resposta]);
  const textoPrimeiraResposta=String(primeira.resposta||"");
  const respostaDeConfirmacao=verificarAutorizacaoGeracao([{role:"assistant",content:textoPrimeiraResposta}],"Sim, pode gerar meu orçamento com esses dados.").permitido && textoPrimeiraResposta.includes("?");
  testes.push({nome:"IA fez pergunta explícita de confirmação",passou:respostaDeConfirmacao,detalhe:"respostaIA="+textoPrimeiraResposta.slice(0,400)});
  // Não fabrica autorização: apenas prossegue se o próprio modelo tiver pedido confirmação contextual.
  if(!respostaDeConfirmacao){
   return Response.json({ok:false,total:8,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Não houve pergunta explícita reconhecida. Conferir respostaIA para distinguir pendência legítima de falha; nenhum orçamento criado."});
  }
  const aceite="Sim, pode gerar meu orçamento com esses dados.";
  await db.query("INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto) VALUES($1,$2,'ENTRADA','TEXT',$3)",[threadId,tag+"-2",aceite]);
  const segunda=await processarMensagemIA(threadId,aceite);
  testes.push({nome:"IA validou aceite contextual",passou:segunda?.orcamento_confirmado===true});
  if(segunda?.orcamento_confirmado!==true) return Response.json({ok:false,total:8,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Sem autorização contextual o ERP não foi acionado."});
  const gerado=await criarOuAtualizarOrcamentoWhatsapp({threadId,clienteId:clienteId!,solicitouOrcamento:segunda.solicitou_orcamento||primeira.solicitou_orcamento,dados:segunda.dados_coletados,resumo:segunda.resumo});
  processoId=gerado?.id||null;
  testes.push({nome:"ERP criou orçamento a partir dos dados da IA",passou:Boolean(processoId&&gerado?.criado)});
  if(!processoId)return Response.json({ok:false,total:8,aprovados:testes.filter(x=>x.passou).length,testes,limite:"ERP bloqueou criação com dados incompletos; nenhuma substituição por dados artificiais foi feita."});
  const [p,pi,empresa]=await Promise.all([
   db.query("SELECT p.*,c.nome cliente_nome FROM processos p JOIN clientes c ON c.id=p.cliente_id WHERE p.id=$1",[processoId]),
   db.query("SELECT i.*,pr.codigo,pr.nome produto_nome,pr.tamanho,pr.unidade FROM processo_itens i LEFT JOIN produtos pr ON pr.id=i.produto_id WHERE i.processo_id=$1 ORDER BY i.id",[processoId]),
   db.query("SELECT * FROM empresa_configuracao WHERE id=1")
  ]);
  const pdfResposta=await renderizarOrcamentoPdf(p.rows[0],pi,empresa,{rows:[{dados_coletados:segunda.dados_coletados}]});
  const pdf=Buffer.from(await pdfResposta.arrayBuffer());
  testes.push({nome:"PDF válido com itens vinculados",passou:pi.rows.length>0&&pdf.subarray(0,5).toString()==="%PDF-"});
  return Response.json({ok:testes.length===8&&testes.every(t=>t.passou),total:8,aprovados:testes.filter(x=>x.passou).length,testes,semMeta:true,
   limite:"Integra a resposta real de processarMensagemIA ao ERP e PDF em dados fictícios. Se a IA não perguntar confirmação, bloqueia antes de criar. Não aciona WhatsApp/cron."});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e).slice(0,250),testes,total:8,aprovados:testes.filter(x=>x.passou).length},{status:500});}
 finally{
  if(threadId)await db.query("DELETE FROM whatsapp_thread_mensagens WHERE thread_id=$1",[threadId]).catch(()=>{});
  if(threadId)await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]).catch(()=>{});
  if(processoId)await db.query("DELETE FROM processos WHERE id=$1",[processoId]).catch(()=>{});
  if(clienteId)await db.query("DELETE FROM clientes WHERE id=$1",[clienteId]).catch(()=>{});
 }
}
