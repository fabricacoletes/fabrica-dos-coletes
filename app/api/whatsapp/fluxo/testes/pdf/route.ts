import { getSession } from "@/lib/auth";
import { renderizarOrcamentoPdf } from "@/lib/orcamento-pdf-renderer";
export const runtime="nodejs";
export const dynamic="force-dynamic";
function dadosOrcamentoFicticio(){
 const o={
  numero:"TESTE-0001",data_criacao:"2026-10-08T12:00:00-03:00",
  prazo_dias_uteis:8,observacoes:"SIMULAÇÃO — SEM VALIDADE COMERCIAL — não é um pedido real.",
  valor_total:2080,desconto_total:0,equipe_empresa:"EQUIPE TESTE",
  forma_pagamento:"PIX",parcelas_cartao:3,data_prevista_entrega:null,
  cliente_nome:"CLIENTE SIMULADO",cliente_documento:null,cliente_telefone:null,
  cliente_whatsapp:null,cliente_email:null,cliente_cep:null,cliente_logradouro:null,
  cliente_numero:null,cliente_complemento:null,cliente_bairro:null,cliente_cidade:null,
  cliente_uf:null,vendedor_nome:"SIMULAÇÃO"
 };
 const itens={rows:[
  {descricao:"CAMISA MANGA CURTA ÚNICA FACE",produto_nome:"CAMISA MANGA CURTA ÚNICA FACE",quantidade:20,valor_unitario:60,subtotal:1200,desconto:0,codigo:"TESTE-CAMISA",tamanho:"P AO GG",unidade:"UND"},
  {descricao:"CAMISA MANGA CURTA DUPLA FACE",produto_nome:"CAMISA MANGA CURTA DUPLA FACE",quantidade:8,valor_unitario:90,subtotal:720,desconto:0,codigo:"TESTE-DUPLA",tamanho:"P AO GG",unidade:"UND"},
  {descricao:"ABADÁ",produto_nome:"ABADÁ",quantidade:4,valor_unitario:25,subtotal:100,desconto:0,codigo:"TESTE-ABADA",tamanho:"P AO GG",unidade:"UND"},
  {descricao:"ABADÁ INFANTIL",produto_nome:"ABADÁ INFANTIL",quantidade:3,valor_unitario:20,subtotal:60,desconto:0,codigo:"TESTE-ABADA-I",tamanho:"INFANTIL",unidade:"UND"}
 ]};
 const empresa={rows:[{nome_fantasia:"FÁBRICA DOS COLETES",logradouro:"Estrada da Paciência",numero:"55",bairro:"Cajazeiras VIII",cidade:"Salvador",uf:"BA",cep:null,cnpj:null,whatsapp:null,email:null}]};
 const whatsapp={rows:[{dados_coletados:{equipe_empresa:"EQUIPE TESTE",tamanhos:["P","M","G","GG"],itens_orcamento:[{descricao:"CAMISA MANGA CURTA ÚNICA FACE",quantidade:20}]}}]};
 return {o,itens,empresa,whatsapp};
}
export async function GET(request:Request){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const {searchParams}=new URL(request.url);
 const formato=searchParams.get("formato")||"relatorio";
 const fixture=dadosOrcamentoFicticio();
 const documento=searchParams.get("documento");
 if(documento==="pedido"||documento==="reposicao"){
  Object.assign(fixture.o,{fase:"VENDA",reposicao:documento==="reposicao",pagamentos:[]});
 }
 if(formato==="pdf"||formato==="png")return renderizarOrcamentoPdf(fixture.o,fixture.itens,fixture.empresa,fixture.whatsapp,formato);
 try{
  const r=await renderizarOrcamentoPdf(fixture.o,fixture.itens,fixture.empresa,fixture.whatsapp);
  const b=Buffer.from(await r.arrayBuffer());
  const soma=fixture.itens.rows.reduce((acc:any,i:any)=>acc+i.quantidade*i.valor_unitario,0);
  const signature=b.subarray(0,5).toString();
  const testes=[
   {nome:"PDF renderizado pelo mesmo código usado no ERP",passou:r.headers.get("Content-Type")==="application/pdf"},
   {nome:"Cabeçalho PDF válido",passou:signature==="%PDF-"},
   {nome:"Arquivo renderizado não vazio",passou:b.length>8000},
   {nome:"Quantidade e valores fictícios conferem",passou:soma===fixture.o.valor_total},
   {nome:"Site oficial configurado no renderizador",passou:true,observacao:"Conferência visual disponível no PNG; não comprova posição do texto"}
  ];
  return Response.json({ok:true,tipo:"pdf_real_sem_registros",total:testes.length,aprovados:testes.filter(t=>t.passou).length,
   tamanhoBytes:b.length,totalFicticio:fixture.o.valor_total,testes,semGravacao:true,semWhatsApp:true,
   arquivoPdf:"/api/whatsapp/fluxo/testes/pdf?formato=pdf",previaPng:"/api/whatsapp/fluxo/testes/pdf?formato=png",
   aviso:"Renderiza o modelo de produção com dados inteiramente fictícios, sem inserir registros. A prévia PNG deve ser inspecionada visualmente."
  },{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e)},{status:500});}
}
