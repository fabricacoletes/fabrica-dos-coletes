import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {garantirClienteWhatsapp,criarOuAtualizarOrcamentoWhatsapp} from "@/lib/whatsapp-customer-flow";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
import {renderizarOrcamentoPdf} from "@/lib/orcamento-pdf-renderer";
export const runtime="nodejs";export const dynamic="force-dynamic";export const maxDuration=180;
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")
  return Response.json({ok:false,erro:"Somente homologação isolada"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 let threadId:string|null=null,clienteId:string|null=null,processoId:string|null=null;
 try{
  await iniciarHomologacao();
  const cfg=await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  const flags=cfg.rows[0];
  const bloqueadas=flags?.automacao_ativa===false&&flags?.fluxo_ia_ativo===false&&flags?.followups_ativos===false;
  testes.push({nome:"Chaves de automação desligadas",passou:bloqueadas});
  if(!bloqueadas)throw Error("Chave de automação ligada; abortado");
  const produtos=await db.query("SELECT id,codigo,nome,preco FROM produtos WHERE ativo=true AND codigo LIKE 'TEST-%' ORDER BY codigo LIMIT 2");
  if(produtos.rows.length!==2)throw Error("Catálogo de testes incompleto");
  const tag="ERP-IA-LAB-"+crypto.randomUUID();
  const cliente=await garantirClienteWhatsapp({waId:"000000"+Date.now()+Math.floor(Math.random()*100000),nome:"CLIENTE FICTICIO ERP"});
  clienteId=String(cliente.id);
  const t=await db.query("INSERT INTO whatsapp_threads(wa_id,nome,cliente_id,modo_atendimento) VALUES($1,'CLIENTE FICTICIO ERP',$2,'IA') RETURNING id",[tag,clienteId]);
  threadId=String(t.rows[0].id);
  const dados=(n:number)=>({nome_cliente:"CLIENTE FICTICIO ERP",equipe_empresa:"TIME LAB",itens_orcamento:produtos.rows.map((p:any,i:number)=>({produto_id:p.id,codigo:p.codigo,descricao:p.nome,quantidade:i===0?n:5})),__controle:{alteracoes_pendentes:{}}});
  const historico=[{role:"assistant",content:"Resumo do orçamento: 20 unidades do primeiro produto e 5 do segundo. Posso gerar seu orçamento com esses dados?"}];
  const autorizado=verificarAutorizacaoGeracao(historico,"Sim, pode gerar").permitido;
  testes.push({nome:"Confirmação ligada ao resumo permite prosseguir",passou:autorizado});
  testes.push({nome:"Confirmação isolada não autoriza",passou:!verificarAutorizacaoGeracao([],"Sim, pode gerar").permitido});
  testes.push({nome:"Negativa não autoriza",passou:!verificarAutorizacaoGeracao(historico,"Ainda não, espere").permitido});
  if(!autorizado)throw Error("Falha de autorização contextual");
  const args=(data:any)=>({threadId:threadId!,clienteId:clienteId!,solicitouOrcamento:true,solicitouReposicao:false,dados:data,resumo:"TESTE CONTROLADO"});
  const criado=await criarOuAtualizarOrcamentoWhatsapp(args(dados(20)));
  processoId=criado?.id||null;
  testes.push({nome:"ERP criou orçamento fictício",passou:Boolean(processoId&&criado?.criado)});
  if(!processoId)throw Error("ERP não criou orçamento");
  const repetido=await criarOuAtualizarOrcamentoWhatsapp(args(dados(20)));
  const count=await db.query("SELECT count(*)::int n FROM processos WHERE id=$1 AND fase='ORCAMENTO'",[processoId]);
  testes.push({nome:"Repetição usa mesmo orçamento",passou:repetido?.id===processoId&&repetido?.criado===false&&count.rows[0]?.n===1});
  const alterado=await criarOuAtualizarOrcamentoWhatsapp(args(dados(15)));
  const itens=await db.query("SELECT quantidade,subtotal FROM processo_itens WHERE processo_id=$1 ORDER BY quantidade DESC",[processoId]);
  const total=Number(itens.rows.reduce((s:number,x:any)=>s+Number(x.subtotal),0));
  const esperado=Number(produtos.rows[0].preco)*15+Number(produtos.rows[1].preco)*5;
  const p=await db.query("SELECT p.*,c.nome cliente_nome FROM processos p JOIN clientes c ON c.id=p.cliente_id WHERE p.id=$1",[processoId]);
  testes.push({nome:"Alteração preserva orçamento original sem duplicar itens",passou:alterado?.id===processoId&&itens.rows.length===2});
  testes.push({nome:"Quantidade alterada e total recalculado",passou:Math.abs(total-esperado)<0.01&&Math.abs(Number(p.rows[0]?.valor_total)-esperado)<0.01});
  const empresa=await db.query("SELECT * FROM empresa_configuracao WHERE id=1");
  const pi=await db.query("SELECT i.*,pr.codigo,pr.nome produto_nome,pr.tamanho,pr.unidade FROM processo_itens i LEFT JOIN produtos pr ON pr.id=i.produto_id WHERE i.processo_id=$1 ORDER BY i.id",[processoId]);
  const pdfResposta=await renderizarOrcamentoPdf(p.rows[0],pi,empresa,{rows:[{dados_coletados:dados(15)}]});
  const pdf=Buffer.from(await pdfResposta.arrayBuffer());
  testes.push({nome:"PDF válido após atualização",passou:pdf.subarray(0,5).toString()==="%PDF-"&&pdf.length>8000});
  return Response.json({ok:testes.every(x=>x.passou),total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,semMeta:true,openAiExecutada:false,limite:"Exercita autorização determinística, rotinas reais do ERP, atualização de itens e PDF no banco isolado. Não executa a OpenAI neste teste e não representa fluxo completo IA→ERP em produção."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e).slice(0,250),testes,total:testes.length,aprovados:testes.filter(x=>x.passou).length},{status:500});}
 finally{
  if(threadId)await db.query("DELETE FROM whatsapp_thread_mensagens WHERE thread_id=$1",[threadId]).catch(()=>{});
  if(threadId)await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]).catch(()=>{});
  if(processoId)await db.query("DELETE FROM processos WHERE id=$1",[processoId]).catch(()=>{});
  if(clienteId)await db.query("DELETE FROM clientes WHERE id=$1",[clienteId]).catch(()=>{});
 }
}
