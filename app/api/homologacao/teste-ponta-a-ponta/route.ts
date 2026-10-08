import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {garantirClienteWhatsapp,criarOuAtualizarOrcamentoWhatsapp} from "@/lib/whatsapp-customer-flow";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
import {renderizarOrcamentoPdf} from "@/lib/orcamento-pdf-renderer";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||
    process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")
  return Response.json({ok:false,erro:"Homologação isolada obrigatória."},{status:403});
 let clienteId:string|null=null,threadId:string|null=null,processoId:string|null=null;
 const etapas:Array<{nome:string;passou:boolean;detalhe?:string}>=[];
 try{
  await iniciarHomologacao();
  const desligado=await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1");
  const f=desligado.rows[0]||{};
  const chavesDesligadas=f.automacao_ativa===false&&f.fluxo_ia_ativo===false&&f.followups_ativos===false;
  etapas.push({nome:"Chaves reais da homologação estão desligadas",passou:chavesDesligadas});
  if(!chavesDesligadas)throw Error("Chaves não estão desligadas");
  const produtos=await db.query("SELECT id,codigo,nome,preco FROM produtos WHERE ativo=true AND codigo LIKE 'TEST-%' ORDER BY codigo LIMIT 2");
  if(produtos.rows.length!==2)throw Error("Produtos fictícios indisponíveis");
  etapas.push({nome:"Dois produtos vieram do banco isolado",passou:produtos.rows.length===2});
  const numeroFicticio="000000"+Date.now().toString()+String(Math.floor(Math.random()*10000)).padStart(4,"0");
  const cliente=await garantirClienteWhatsapp({waId:numeroFicticio,nome:"CLIENTE FICTICIO DE HOMOLOGACAO"});
  clienteId=cliente.id;
  etapas.push({nome:"Cadastro pela rotina real do WhatsApp, no banco fictício",passou:!!clienteId});
  const t=await db.query(`
    INSERT INTO whatsapp_threads(wa_id,nome,cliente_id,modo_atendimento,dados_coletados)
    VALUES($1,$2,$3,'IA','{}'::jsonb) RETURNING id
   `,[numeroFicticio,"CLIENTE FICTICIO DE HOMOLOGACAO",clienteId]);
  threadId=t.rows[0].id;
  etapas.push({nome:"Conversa de homologação registrada no banco isolado",passou:!!threadId});
  const autoriza=verificarAutorizacaoGeracao([
   {role:"assistant",content:"Você confirma os 20 produtos do primeiro modelo e 5 do segundo? Posso gerar seu orçamento com esses dados?"}
  ],"Sim, pode gerar");
  const bloqueia=verificarAutorizacaoGeracao([],"Sim, pode gerar");
  etapas.push({nome:"Aceite contextual permitido e confirmação solta bloqueada",passou:autoriza.permitido&&!bloqueia.permitido});
  if(!autoriza.permitido||bloqueia.permitido)throw Error("Autorização contextual falhou");
  const itens=produtos.rows.map((p:any,i:number)=>({
   produto_id:p.id,codigo:p.codigo,descricao:p.nome,quantidade:i===0?20:5
  }));
  const dados={nome_cliente:"CLIENTE FICTICIO DE HOMOLOGACAO",equipe_empresa:"EQUIPE DE TESTE",itens_orcamento:itens,__controle:{alteracoes_pendentes:{}}};
  const orcamento=await criarOuAtualizarOrcamentoWhatsapp({
   threadId:threadId!,clienteId:clienteId!,solicitouOrcamento:true,
   solicitouReposicao:false,dados,resumo:"ORCAMENTO DE HOMOLOGACAO — SEM VALIDADE COMERCIAL"
  });
  processoId=orcamento?.id||null;
  etapas.push({nome:"Rotina real do ERP criou orçamento somente no banco de teste",passou:!!processoId&&orcamento?.criado===true});
  if(!processoId)throw Error("Rotina do ERP recusou orçamento de teste");
  const [p,pi,empresa]=await Promise.all([
   db.query("SELECT p.*,c.nome AS cliente_nome FROM processos p JOIN clientes c ON c.id=p.cliente_id WHERE p.id=$1",[processoId]),
   db.query(`SELECT i.*,pr.codigo,pr.nome AS produto_nome,pr.tamanho,pr.unidade
             FROM processo_itens i LEFT JOIN produtos pr ON pr.id=i.produto_id
             WHERE i.processo_id=$1 ORDER BY i.id`,[processoId]),
   db.query("SELECT * FROM empresa_configuracao WHERE id=1")
  ]);
  const totalEsperado=produtos.rows.reduce((s:number,p:any,i:number)=>s+Number(p.preco)*(i===0?20:5),0);
  const total=Number(p.rows[0]?.valor_total||0);
  etapas.push({nome:"Dois itens reais do orçamento vinculados e total correto",passou:pi.rows.length===2&&Math.abs(total-totalEsperado)<0.01});
  const response=await renderizarOrcamentoPdf(p.rows[0],pi,empresa,{rows:[{dados_coletados:dados}]});
  const pdf=Buffer.from(await response.arrayBuffer());
  etapas.push({nome:"PDF emitido com dados lidos do orçamento fictício real",passou:pdf.subarray(0,5).toString()==="%PDF-"&&pdf.length>8000});
  return Response.json({ok:true,ambiente:"HOMOLOGACAO",total:etapas.length,aprovados:etapas.filter(x=>x.passou).length,
   etapas,valorFicticio:total,tamanhoPdf:pdf.length,openAiChamado:false,
   envioMeta:false,producaoAlterada:false,limite:"Testa cadastro, geração ERP e PDF reais no banco isolado; não chama OpenAI nem recebe webhook externo.",
   limpeza:"Rotina de limpeza em finally, depois da resposta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){
  return Response.json({ok:false,ambiente:"HOMOLOGACAO",etapas,erro:String(e?.message||e).slice(0,300),
   envioMeta:false,producaoAlterada:false},{status:500});
 }finally{
  if(threadId)await db.query("DELETE FROM whatsapp_threads WHERE id=$1",[threadId]).catch(e=>console.error("[homologacao-limpeza-thread]",e?.message));
  if(processoId)await db.query("DELETE FROM processos WHERE id=$1",[processoId]).catch(e=>console.error("[homologacao-limpeza-orcamento]",e?.message));
  if(clienteId)await db.query("DELETE FROM clientes WHERE id=$1",[clienteId]).catch(e=>console.error("[homologacao-limpeza-cliente]",e?.message));
 }
}
