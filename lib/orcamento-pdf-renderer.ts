import {nomeFormaPagamento} from "@/lib/payment-methods";
import { quoteTotal } from "@/lib/quote-total";
import { COMPANY_LOGO_DATA_URI } from "@/lib/company-logo";
import puppeteer from "puppeteer-core";
import { formatPhone } from "@/lib/phone";
import { nomeArquivoOrcamento } from "@/lib/orcamento-filename";

// Limit concurrent Chromium launches in each Node process. The container init
// reaps orphaned children; this queue also bounds bursts of PDF requests.
let filaPdf: Promise<void> = Promise.resolve();
let pendentesPdf = 0;
const LIMITE_PDF_PENDENTES = 4;

export async function fecharNavegadorPdf(browser:any, limiteMs=5000) {
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    await Promise.race([
      browser.close(),
      new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error("PDF browser close timeout")),limiteMs);}),
    ]);
  } catch {
    // Only the Chromium process created for this render may be terminated.
    try { browser.process?.()?.kill("SIGKILL"); } catch {}
  } finally {
    if(timer)clearTimeout(timer);
  }
}

function esc(v:any){
  return String(v??"")
    .replace(/&/g,"&amp;")
    .replace(/</g,"&lt;")
    .replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;");
}

function moeda(v:any){
  return Number(v||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

function numero(v:any){
  return Number(v||0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
}

function dataBR(v:any){
  if(!v)return "";
  const d=new Date(v);
  if(Number.isNaN(d.getTime()))return "";
  return d.toLocaleDateString("pt-BR",{timeZone:"America/Bahia"});
}


export async function renderizarOrcamentoPdf(o:any,itens:{rows:any[]},empresa:any,whatsapp:any,formato:"pdf"|"png"="pdf"){
  const documento=o.reposicao===true?"REPOSIÇÃO":o.fase==="VENDA"?"PEDIDO":"ORÇAMENTO";
  const documentoProducao=documento==="PEDIDO"||documento==="REPOSIÇÃO";
  const cadastro=(empresa as any).rows?.[0]??{};
  const enderecoAnterior=String(cadastro.logradouro||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase()==="estrada da paciencia"&&String(cadastro.numero||"").trim()==="55";
  const emp=enderecoAnterior?{...cadastro,logradouro:"Rua Artênio Castro Valente",numero:"2020",complemento:null,bairro:"Canabrava",cidade:"Salvador",uf:"BA",cep:"41260-300"}:cadastro;
  const empresaEndereco=enderecoAnterior?"Rua Artênio Castro Valente, 2020 - Canabrava":[emp.logradouro,emp.numero,emp.complemento,emp.bairro].filter(Boolean).join(", ");
  const empresaCidade=[emp.cidade,emp.uf].filter(Boolean).join("/");
  const clienteEndereco=[o.cliente_logradouro,o.cliente_numero,o.cliente_complemento,o.cliente_bairro].filter(Boolean).join(", ");
  const prazoConfigurado=Number(emp.prazo_entrega_dias_uteis);
  const prazo=Number.isInteger(prazoConfigurado)&&prazoConfigurado>=1&&prazoConfigurado<=365?prazoConfigurado:10;
  const previsao=`${prazo} ${prazo===1?"dia útil":"dias úteis"} a partir da aprovação do layout.`;
  const dadosWhatsapp=(whatsapp as any).rows?.[0]?.dados_coletados??{};
  const equipeWhatsapp=String(
    dadosWhatsapp?.equipe_empresa??dadosWhatsapp?.equipe??dadosWhatsapp?.time??dadosWhatsapp?.empresa??""
  ).trim();
  const equipeEmpresa=String(o.equipe_empresa||o.cliente_equipe_empresa||equipeWhatsapp||"-").trim();
  const prefixoEquipe=equipeEmpresa&&equipeEmpresa!=="-"?`${equipeEmpresa.toLocaleUpperCase("pt-BR")} - `:"";
  const tituloDocumento=`${prefixoEquipe}${documento} Nº ${o.numero}`;

  const descricaoLinhas:string[]=[];
  const adicionarDescricao=(rotulo:string,valor:any)=>{
    if(valor==null||valor==="")return;
    if(Array.isArray(valor)){
      const itens=valor.map((v:any)=>{
        if(v&&typeof v==="object"){
          return Object.entries(v)
            .filter(([,x])=>x!=null&&x!=="")
            .map(([k,x])=>k.replace(/_/g," ")+": "+String(x))
            .join(" | ");
        }
        return String(v);
      }).filter(Boolean);
      if(itens.length)descricaoLinhas.push(rotulo+": "+itens.join("; "));
      return;
    }
    if(typeof valor==="object"){
      const partes=Object.entries(valor)
        .filter(([,x])=>x!=null&&x!=="")
        .map(([k,x])=>k.replace(/_/g," ")+": "+String(x));
      if(partes.length)descricaoLinhas.push(rotulo+": "+partes.join(" | "));
      return;
    }
    descricaoLinhas.push(rotulo+": "+String(valor));
  };

  adicionarDescricao("Nomes e números",dadosWhatsapp?.nomes_numeros);
  adicionarDescricao("Nomes",dadosWhatsapp?.nomes);
  adicionarDescricao("Números",dadosWhatsapp?.numeros);
  adicionarDescricao("Tamanhos",dadosWhatsapp?.tamanhos);
  adicionarDescricao("Personalização",dadosWhatsapp?.personalizacao);
  adicionarDescricao("Jogadores",dadosWhatsapp?.jogadores);
  adicionarDescricao("Atletas",dadosWhatsapp?.atletas);

  if(!descricaoLinhas.length&&Array.isArray(dadosWhatsapp?.itens_orcamento)){
    for(const item of dadosWhatsapp.itens_orcamento){
      const descricao=String(item?.descricao??item?.produto??"").trim();
      if(descricao)descricaoLinhas.push(descricao);
    }
  }
  const descricaoWhatsapp=descricaoLinhas.join("\n");

  const totalQuantidade=itens.rows.reduce((s:number,i:any)=>s+Number(i.quantidade||0),0);
  const totalBruto=itens.rows.reduce((s:number,i:any)=>s+(Number(i.quantidade||0)*Number(i.valor_unitario||0)),0);
  const totalDesconto=itens.rows.reduce((s:number,i:any)=>s+Number(i.desconto||0),0)+Number(o.desconto_total||0);
  const somaItens=itens.rows.reduce((s:number,i:any)=>s+Math.round(Number(i.subtotal||0)*100),0)/100;
  let totalLiquido:number;
  try{
    totalLiquido=quoteTotal(o.valor_total,somaItens,o.desconto_total).liquido;
  }catch(error:any){
    return Response.json({ok:false,erro:error?.message??"Total do orçamento inválido."},{status:409});
  }

  const historicoPagamentos=Array.isArray(o.pagamentos)?o.pagamentos:[];
  const valorPago=Array.isArray(o.pagamentos)
    ?historicoPagamentos.reduce((sum:number,p:any)=>sum+Math.round(Number(p.valor||0)*100),0)/100
    :Math.round(Number(o.valor_pago_atual??o.valor_pago??0)*100)/100;
  const linhasPagamentos=historicoPagamentos.map((p:any,index:number)=>`<tr>
    <td class="center">${index+1}</td>
    <td>${esc(dataBR(p.criado_em))}</td>
    <td class="num">${moeda(p.valor)}</td>
    <td>${esc(nomeFormaPagamento(p.forma))}${p.forma==="CARTAO"&&Number(p.parcelas)>1?" ("+esc(p.parcelas)+"x)":""}</td>
    <td class="payment-observation">${esc(String(p.observacao||"").replace(/\r\n?/g,"\n"))}</td>
  </tr>`).join("");
  const valorPendente=Math.max(0,Math.round((totalLiquido-valorPago)*100)/100);

  const rows=itens.rows.map((i:any,index:number)=>`
    <tr>
      <td class="center">${index+1}</td>
      <td>${esc(i.produto_nome||"Produto não vinculado")}${i.tamanho?`<div class="sub">Tamanho: ${esc(i.tamanho)}</div>`:""}</td>
      <td class="num">${esc(String(i.unidade||"UN").toUpperCase()==="M²"?"M²":"UN")}</td>
      <td class="num">${numero(i.quantidade)}</td>
      <td class="num">${numero(i.valor_unitario)}</td>
      <td class="num">${Number(i.desconto||0)>0?numero(i.desconto):"------"}</td>
      <td class="num">${numero(i.subtotal)}</td>
    </tr>`).join("");

  const pagamento="Pix, Cartão e Espécie";

  const temValor=(v:any)=>{
    if(v==null||v==="")return false;
    if(Array.isArray(v))return v.some(temValor);
    if(typeof v==="object")return Object.values(v).some(temValor);
    return String(v).trim().length>0;
  };
  const tamanhosInformados=temValor(dadosWhatsapp?.tamanhos);
  const observacaoTamanhos="Os valores deste orçamento consideram peças nos tamanhos do P ao GG. Para tamanhos especiais, serão aplicados os seguintes acréscimos por peça: XG + R$ 8,00, XGG + R$ 16,00 e Sob Medida + R$ 32,00. Caso os tamanhos já tenham sido informados no orçamento, serão considerados os valores correspondentes.";
  const observacaoFrete="O valor do frete ou envio do material não está incluso neste orçamento e será de responsabilidade do cliente. O custo será calculado conforme a forma de envio escolhida, destino, transportadora ou serviço de entrega utilizado.";

  const html=`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<style>
  *{box-sizing:border-box}
  @page{size:A4;margin:8mm}
  body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;background:#fff;font-size:10px}
  .sheet{width:100%;padding:0}
  .header{
    display:grid;
    grid-template-columns:88px 1fr 210px;
    gap:10px;
    align-items:center;
    min-height:82px;
    border:1px solid #cfcfcf;
    padding:8px 10px;
  }
  .logo{width:78px;height:66px;object-fit:contain}
  .company-name{font-size:15px;font-weight:800;margin-bottom:2px}
  .company-data{font-size:9.5px;line-height:1.28}
  .company-right{text-align:right;font-size:9.5px;line-height:1.28;font-weight:600}
  .seller{margin-top:4px}
  .bar{
    margin-top:9px;
    background:#e6e6e6;
    border:1px solid #c9c9c9;
    min-height:24px;
    display:flex;
    align-items:center;
    padding:4px 7px;
    font-weight:800;
  }
  .bar.title{
    position:relative;
    justify-content:center;
    font-size:13px;
    text-align:center;
  }
  .bar.title .budget-title{width:100%;text-align:center;padding:0 88px;overflow-wrap:anywhere}
  .bar.title .budget-date{position:absolute;right:7px;top:50%;transform:translateY(-50%);font-size:10px;text-align:right}
  .delivery-bar span{font-weight:400}
  .inline-row{
    display:grid;
    grid-template-columns:128px 1fr;
    min-height:25px;
    border:1px solid #c9c9c9;
    border-top:0;
  }
  .inline-row b,.inline-row span{padding:5px 6px}
  .inline-row b{border-right:1px solid #c9c9c9}
  .section-title{
    margin-top:8px;
    padding:4px 6px;
    background:#e6e6e6;
    border:1px solid #c9c9c9;
    font-weight:800;
    font-size:10px;
  }
  table{width:100%;border-collapse:collapse}
  th,td{border:1px solid #c9c9c9;padding:5px 5px;vertical-align:middle}
  th{font-weight:800;background:#f8f8f8}
  .client-table{table-layout:fixed}
  .client-table td.label{font-weight:800;background:#fafafa}
  .client-table td:nth-child(1){width:10%}
  .client-table td:nth-child(2){width:40%}
  .client-table td:nth-child(3){width:16%;text-align:left}
  .client-table td:nth-child(4){width:34%;text-align:left}
  .products th{font-size:9.5px}
  .products td{font-size:9.5px}
  .products .name{width:40%}
  .sub{font-size:8px;color:#555;margin-top:2px}
  .center{text-align:center}
  .num{text-align:right;white-space:nowrap}
  .total-row td{background:#e6e6e6;font-weight:800}
  .summary{
    margin-top:8px;
    display:grid;
    grid-template-columns:1fr 230px;
  }
  .summary-right{border:1px solid #d5d5d5}
  .summary-right div{
    display:flex;
    justify-content:space-between;
    gap:12px;
    padding:4px 8px;
    background:#efefef;
    font-weight:800;
  }
  .summary-right div+div{border-top:1px solid #d5d5d5}
  .description-box{
    border:1px solid #c9c9c9;
    border-top:0;
    min-height:48px;
    padding:7px 8px;
    white-space:pre-wrap;
    line-height:1.45;
    font-size:9.5px;
  }
  .observacoes-title{break-after:avoid;page-break-after:avoid}
  .observacoes-box{border:1px solid #c9c9c9;border-top:0;padding:7px 8px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45;font-size:9.5px}
  .payment{table-layout:fixed}
  .payment td,.payment th{height:28px}
  .payment th:nth-child(1),.payment td:nth-child(1){width:16%}
  .payment th:nth-child(2),.payment td:nth-child(2){width:18%}
  .payment th:nth-child(3),.payment td:nth-child(3){width:66%}
  .payment td.value{text-align:right;font-weight:400;white-space:nowrap}
  .payment td:nth-child(1),.payment td:nth-child(2){text-align:right}
  .payment-history{table-layout:fixed;font-size:9px}\n  .payment-history thead{display:table-header-group}\n  .payment-history tr{break-inside:avoid;page-break-inside:avoid}\n  .payment-history td{vertical-align:top;overflow-wrap:anywhere}\n  .payment-observation{white-space:pre-wrap}\n  .order-financial{table-layout:fixed;margin-top:10px}
  .order-financial th{width:33.333%;text-align:center}
  .order-financial td{text-align:right;font-weight:700;padding:7px}
  .financial-closing{break-inside:avoid;page-break-inside:avoid}
  .signature{
    margin-top:14px;
    height:58px;
    border:2px solid #222;
    display:flex;
    align-items:flex-end;
    justify-content:center;
    padding-bottom:8px;
    position:relative;
  }
  .signature:before{
    content:"";
    position:absolute;
    width:60%;
    border-top:1px solid #777;
    bottom:23px;
  }
  .signature span{font-size:9px}
  .obs{
    margin-top:8px;
    border:1px solid #c9c9c9;
    padding:6px;
    min-height:28px;
    line-height:1.35;
  }
  .policy-note{
    margin-top:8px;
    border:1px solid #c9c9c9;
    padding:7px 8px;
    line-height:1.4;
    font-size:6.5pt;
  }
  .policy-note+.policy-note{margin-top:10px}
  .policy-title{font-size:6.5pt;font-weight:800;margin-bottom:3px}
  .policy-note p{font-size:6.5pt;line-height:1.4}
  .production-process{margin-top:8px;break-inside:avoid;page-break-inside:avoid}
  .production-process td{height:27px}
  .production-process td:nth-child(1),.production-process td:nth-child(3){width:18%;white-space:nowrap;font-size:9px}
  .production-process td:nth-child(2),.production-process td:nth-child(4){width:32%}
  .art-approval{break-inside:avoid;page-break-inside:avoid}
  .art-approval p{margin:6px 0 0}
  .footer{
    margin-top:9px;
    text-align:right;
    font-size:7.5px;
    font-style:italic;
    color:#555;
  }
</style>
</head>
<body>
<div class="sheet">
  <div class="header">
    <img class="logo" src="${COMPANY_LOGO_DATA_URI}" alt="Logo"/>
    <div>
      <div class="company-name">${esc(emp.nome_fantasia||emp.razao_social||"FÁBRICA DOS COLETES")}</div>
      <div class="company-data">
        ${emp.cnpj?`CNPJ: ${esc(emp.cnpj)}<br/>`:""}
        ${empresaEndereco?esc(empresaEndereco)+"<br/>":""}
        ${empresaCidade?esc(empresaCidade)+(emp.cep?" - CEP: "+esc(emp.cep):"")+"<br/>":""}
      </div>
    </div>
    <div class="company-right">
      ${emp.whatsapp?esc(formatPhone(emp.whatsapp))+"<br/>":""}
      ${emp.email?esc(emp.email)+"<br/>":""}
      <a href="https://www.fabricadoscoletes.com.br/" style="color:inherit;text-decoration:none">www.fabricadoscoletes.com.br</a><br/>
      <div class="seller">Vendedor: ${esc(o.vendedor_nome||"-")}</div>
    </div>
  </div>

  <div class="bar title">
    <span class="budget-title">${esc(tituloDocumento)}</span>
    <span class="budget-date">${dataBR(o.data_pagamento_confirmado||o.data_criacao)}</span>
  </div>

  <div class="bar delivery-bar"><strong>PREVISÃO DE ENTREGA:</strong>&nbsp;<span>${previsao}</span></div>

  <div class="inline-row">
    <b>NOME DA EQUIPE:</b>
    <span>${esc(equipeEmpresa)}</span>
  </div>

  ${documentoProducao?`<table class="client-table production-process">
    <tr><td class="label">LAYOUT APROVAÇÃO:</td><td></td><td class="label">PRENSA:</td><td></td></tr>
    <tr><td class="label">COSTURA:</td><td></td><td class="label">PREVISÃO ENTREGA:</td><td></td></tr>
  </table>`:""}

  <div class="section-title">DADOS DO CLIENTE</div>
  <table class="client-table">
    <tr>
      <td class="label">Cliente:</td>
      <td>${esc(o.cliente_nome||"-")}</td>
      <td class="label">CNPJ/CPF:</td>
      <td>${esc(o.cliente_documento||"")}</td>
    </tr>
    <tr>
      <td class="label">Endereço:</td>
      <td>${esc(clienteEndereco)}</td>
      <td class="label">CEP:</td>
      <td>${esc(o.cliente_cep||"")}</td>
    </tr>
    <tr>
      <td class="label">Cidade:</td>
      <td>${esc(o.cliente_cidade||"")}</td>
      <td class="label">Estado:</td>
      <td>${esc(o.cliente_uf||"")}</td>
    </tr>
    <tr>
      <td class="label">Telefone:</td>
      <td>${esc(formatPhone(o.cliente_whatsapp||o.cliente_telefone||""))}</td>
      <td class="label">E-mail:</td>
      <td>${esc(o.cliente_email||"")}</td>
    </tr>
  </table>

  <div class="section-title">PRODUTOS</div>
  <table class="products">
    <thead>
      <tr>
        <th style="width:34px">ITEM</th>
        <th class="name">NOME</th>
        <th style="width:48px">UND.</th>
        <th style="width:60px">QTD.</th>
        <th style="width:75px">VR. UNIT.</th>
        <th style="width:62px">DESC.</th>
        <th style="width:78px">SUBTOTAL</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
      <tr class="total-row">
        <td colspan="3">TOTAL</td>
        <td class="num">${numero(totalQuantidade)}</td>
        <td class="num">—</td>
        <td class="num">${totalDesconto>0?numero(totalDesconto):"0,00"}</td>
        <td class="num">${numero(totalLiquido)}</td>
      </tr>
    </tbody>
  </table>

  <div class="summary">
    <div></div>
    <div class="summary-right">
      <div><span>SUBTOTAL:</span><span>${moeda(totalBruto)}</span></div>
      <div><span>DESCONTOS:</span><span>${moeda(totalDesconto)}</span></div>
      <div><span>TOTAL:</span><span>${moeda(totalLiquido)}</span></div>
    </div>
  </div>

  ${descricaoWhatsapp?`<div class="section-title">DESCRIÇÃO</div>
  <div class="description-box">${esc(descricaoWhatsapp)}</div>`:""}

  ${o.fase==="VENDA"||String(o.observacoes??"").trim()?`<div class="section-title observacoes-title">${o.fase==="VENDA"?"OBSERVAÇÕES PARA PRODUÇÃO":"OBSERVAÇÕES"}</div>
  <div class="observacoes-box" style="min-height:42px">${esc(String(o.observacoes).replace(/\r\n?/g,"\n"))}</div>`:""}

  ${!documentoProducao?`<div class="section-title">DADOS DO PAGAMENTO</div>
  <table class="payment">
    <thead>
      <tr>
        <th>VALIDADE</th>
        <th>VALOR</th>
        <th>FORMA DE PAGAMENTO</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="num">10 dias</td>
        <td class="value">${moeda(totalLiquido)}</td>
        <td>${pagamento}</td>
      </tr>
    </tbody>
  </table>

`:""}
  ${!documentoProducao&&!tamanhosInformados?`<div class="policy-note"><div class="policy-title">OBSERVAÇÕES SOBRE TAMANHOS</div>${esc(observacaoTamanhos)}</div>`:""}

  ${!documentoProducao?`<div class="policy-note"><div class="policy-title">FRETE / ENVIO</div>${esc(observacaoFrete)}</div>`:""}

  ${!documentoProducao?`<div class="policy-note art-approval">
    <div class="policy-title">TERMOS DE APROVAÇÃO DE ARTE</div>
    <p><strong>1. Responsabilidade do Cliente:</strong> O cliente deve assegurar a exatidão de todas as informações em seu material, seja em formato digital ou impresso, incluindo telefones, contatos, nomes, datas, textos e imagens. Não nos responsabilizamos por erros após a aprovação final da arte.</p>
    <p><strong>2. Variação de Cores:</strong> Pode haver uma variação de até 10% nos tons das cores durante a impressão, resultando em cores até 10% mais escuras ou claras que o original.</p>
    <p><strong>3. Direitos Autorais:</strong> Imagens enviadas são de propriedade exclusiva da FIL DO BRASIL INDÚSTRIA E COMERCIO . É proibida sua reprodução ou uso sem autorização expressa.</p>
    <p><strong>4. Isenção de Responsabilidade:</strong> Após a aprovação da arte pelo cliente e a aceitação da produção, a Fábrica não se responsabiliza por alterações nos arquivos ou por novas conferências do material.</p>
  </div>`:""}

  ${o.fase==="VENDA"?`<div class="section-title observacoes-title">HISTÓRICO DE PAGAMENTOS</div>
  <table class="payment-history">
    <thead><tr><th style="width:6%">REG.</th><th style="width:13%">DATA</th><th style="width:17%">VALOR PAGO</th><th style="width:23%">FORMA DE PAGAMENTO</th><th style="width:41%">OBSERVAÇÃO</th></tr></thead>
    <tbody>${linhasPagamentos||'<tr><td colspan="5">Nenhum pagamento registrado.</td></tr>'}</tbody>
  </table>`:""}
  <div class="financial-closing">
    ${o.fase==="VENDA"?`<table class="order-financial">
      <thead><tr><th>VALOR PAGO</th><th>VALOR PENDENTE</th><th>VALOR TOTAL</th></tr></thead>
      <tbody><tr><td>${moeda(valorPago)}</td><td>${moeda(valorPendente)}</td><td>${moeda(totalLiquido)}</td></tr></tbody>
    </table>`:""}
    <div class="signature"><span>Assinatura do cliente</span></div>
  </div>

  <div class="footer">${documento==="REPOSIÇÃO"?"Reposição emitida":documento==="PEDIDO"?"Pedido emitido":"Orçamento emitido"} pelo sistema Fábrica dos Coletes</div>
</div>
</body>
</html>`;

  if (pendentesPdf >= LIMITE_PDF_PENDENTES) {
    return Response.json({ok:false,erro:"O gerador de PDF está ocupado. Aguarde alguns segundos e tente novamente."},{status:503,headers:{"Retry-After":"5"}});
  }
  pendentesPdf++;
  let liberarFila!: () => void;
  const anterior = filaPdf;
  filaPdf = new Promise<void>(resolve => { liberarFila = resolve; });
  await anterior;

  let browser:any=null;
  try{
    browser=await puppeteer.launch({
      executablePath:process.env.CHROME_PATH||"/usr/bin/chromium",
      headless:true,
      args:["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage","--renderer-process-limit=2"]
    });
    const page=await browser.newPage();
    await page.setContent(html,{waitUntil:"networkidle0"});
    if(formato==="png"){
      const screenshot=await page.screenshot({type:"png",fullPage:true});
      return new Response(screenshot as any,{headers:{"Content-Type":"image/png","Cache-Control":"no-store"}});
    }
    const pdf=await page.pdf({
      format:"A4",
      printBackground:true,
      margin:{top:"8mm",right:"8mm",bottom:"8mm",left:"8mm"}
    });
    return new Response(pdf as any,{
      headers:{
        "Content-Type":"application/pdf",
        "Content-Disposition":`inline; filename="${nomeArquivoOrcamento(o)}"`,
        "Cache-Control":"no-store"
      }
    });
  }catch(error){
    console.error("[orcamento-pdf] Falha na renderização",error);
    return Response.json({ok:false,erro:"Não foi possível iniciar ou concluir a geração do PDF. Tente novamente em alguns segundos."},{status:503,headers:{"Retry-After":"5"}});
  }finally{
    try {
      if(browser)await fecharNavegadorPdf(browser);
    } finally {
      pendentesPdf--;
      liberarFila();
    }
  }
}


