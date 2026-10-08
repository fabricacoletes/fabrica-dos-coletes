import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { verificarAutorizacaoGeracao } from "@/lib/whatsapp-ai-authorization";
import { validarItensNoCatalogoSomenteLeitura } from "@/lib/whatsapp-customer-flow";
import { renderizarOrcamentoPdf } from "@/lib/orcamento-pdf-renderer";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 try{
  const catalogo=await db.query("SELECT id,codigo,nome,preco FROM produtos WHERE ativo=true ORDER BY nome,codigo");
  const validos=catalogo.rows.filter((p:any)=>Number.isFinite(Number(p.preco))&&Number(p.preco)>0);
  if(!validos.length)return Response.json({ok:false,erro:"Nenhum produto do catálogo disponível para o teste."},{status:409});
  const p=validos[0],q=validos[1]||validos[0],pergunta="Posso gerar seu orçamento com esses dados?";
  const historico=[{role:"assistant",content:"Nome do cliente: CLIENTE TESTE. Produtos confirmados. "+pergunta}];
  const executar=(itens:any[],resposta:string,historia:any[]=historico,pendencias=false,nomeCliente="CLIENTE TESTE")=>{
   const a=verificarAutorizacaoGeracao(historia,resposta);
   const v=validarItensNoCatalogoSomenteLeitura(itens,catalogo.rows);
   const liberado=a.permitido&&Boolean(nomeCliente.trim())&&!pendencias&&v.aprovado;
   return {liberado,autorizacao:a,catalogo:v};
  };
  const item=(x:any,quantidade:number)=>({produto_id:x.id,codigo:x.codigo,descricao:x.nome,quantidade});
  const sucesso=executar([item(p,20),item(q,2)],"Sim, pode gerar");
  const testes=[
   {nome:"Autorização + dois produtos reais do catálogo",passou:sucesso.liberado},
   {nome:"Confirmação solta bloqueia ERP",passou:!executar([item(p,20)],"Sim, pode gerar",[]).liberado},
   {nome:"Sem quantidade bloqueia ERP",passou:!executar([item(p,0)],"Sim, pode gerar").liberado},
   {nome:"Sem cliente bloqueia ERP",passou:!executar([item(p,20)],"Sim, pode gerar",historico,false,"").liberado},
   {nome:"Alteração crítica pendente bloqueia ERP",passou:!executar([item(p,20)],"Sim, pode gerar",historico,true).liberado},
   {nome:"Código incompatível bloqueia ERP",passou:!executar([{...item(p,20),codigo:"CODIGO-INVALIDO"}],"Sim, pode gerar").liberado},
   {nome:"Sem produtos bloqueia ERP",passou:!executar([],"Sim, pode gerar").liberado},
   {nome:"Cliente deseja alterar bloqueia ERP",passou:!executar([item(p,20)],"Quero alterar").liberado}
  ];
  let tamanhoPdf=0,validouPdf=false;
  if(sucesso.liberado){
   const itens=sucesso.catalogo.itens.filter((x:any)=>x.ok).map((x:any)=>({
    produto_nome:x.descricao,descricao:x.descricao,quantidade:x.quantidade,
    valor_unitario:x.valor_unitario,subtotal:x.subtotal,desconto:0,
    codigo:x.codigo,tamanho:null,unidade:"UND"
   }));
   const total=itens.reduce((s:number,i:any)=>s+Number(i.subtotal),0);
   const o={numero:"INTEGRACAO-TESTE",data_criacao:new Date().toISOString(),valor_total:total,desconto_total:0,equipe_empresa:"TIME FICTÍCIO",cliente_nome:"CLIENTE TESTE",observacoes:"Documento fictício sem validade comercial",vendedor_nome:"TESTE AUTOMATIZADO"};
   const empresa={rows:[{nome_fantasia:"FÁBRICA DOS COLETES"}]};
   const whatsapp={rows:[{dados_coletados:{itens_orcamento:itens}}]};
   const r=await renderizarOrcamentoPdf(o,{rows:itens},empresa,whatsapp);
   const b=Buffer.from(await r.arrayBuffer());
   tamanhoPdf=b.length;
   validouPdf=r.headers.get("Content-Type")==="application/pdf"&&b.subarray(0,5).toString()==="%PDF-"&&b.length>8000;
  }
  testes.push({nome:"Itens reais aprovados geram PDF pelo renderizador oficial",passou:validouPdf});
  return Response.json({ok:true,tipo:"integracao_com_orcamento_ficticio",total:testes.length,aprovados:testes.filter(t=>t.passou).length,
   testes,produtosAtivos:catalogo.rows.length,valorTotalFicticio:sucesso.catalogo.valor_total,tamanhoPdf,
   bancoSomenteLeitura:true,pedidosCriados:0,mensagensWhatsApp:0,openAiChamada:false,
   observacao:"Encadeia autorização real, vinculação ao catálogo real e renderização real do PDF com dados falsos; NÃO executa extração OpenAI, inserção ERP, webhook nem envio."
  },{headers:{"Cache-Control":"no-store"}});
 }catch(error:any){return Response.json({ok:false,erro:String(error?.message||error)},{status:500});}
}
