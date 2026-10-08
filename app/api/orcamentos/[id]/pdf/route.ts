import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { COMPANY_LOGO_DATA_URI } from "@/lib/company-logo";
import puppeteer from "puppeteer-core";
import { formatPhone } from "@/lib/phone";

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
  return d.toLocaleDateString("pt-BR");
}

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const [p,itens,empresa,whatsapp]=await Promise.all([
    db.query(`
      SELECT
        p.numero,p.data_criacao,p.prazo_dias_uteis,p.observacoes,p.valor_total,p.desconto_total,p.equipe_empresa,
        p.forma_pagamento,p.parcelas_cartao,p.data_prevista_entrega,
        c.nome AS cliente_nome,c.equipe_empresa AS cliente_equipe_empresa,c.cpf_cnpj AS cliente_documento,c.telefone AS cliente_telefone,
        c.whatsapp AS cliente_whatsapp,c.email AS cliente_email,c.cep AS cliente_cep,
        c.logradouro AS cliente_logradouro,c.numero AS cliente_numero,c.complemento AS cliente_complemento,
        c.bairro AS cliente_bairro,c.cidade AS cliente_cidade,c.uf AS cliente_uf,
        v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
      WHERE p.id=$1 AND p.fase='ORCAMENTO' AND p.ativo=true
      LIMIT 1
    `,[id]),
    db.query(`
      SELECT
        pi.descricao,pi.quantidade,pi.valor_unitario,pi.desconto,pi.subtotal,
        pr.codigo,pr.nome AS produto_nome,pr.tamanho,pr.unidade
      FROM processo_itens pi
      LEFT JOIN produtos pr ON pr.id=pi.produto_id
      WHERE pi.processo_id=$1
      ORDER BY pi.id
    `,[id]),
    db.query("SELECT * FROM empresa_configuracao WHERE id=1").catch(()=>({rows:[] as any[]})),
    db.query(`SELECT dados_coletados,resumo_ia FROM whatsapp_threads WHERE processo_id=$1 ORDER BY atualizado_em DESC LIMIT 1`,[id]).catch(()=>({rows:[] as any[]}))
  ]);

  const o=p.rows[0];
  if(!o)return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});

  const emp=(empresa as any).rows?.[0]??{};
  const empresaEndereco=[emp.logradouro,emp.numero,emp.complemento,emp.bairro].filter(Boolean).join(", ");
  const empresaCidade=[emp.cidade,emp.uf].filter(Boolean).join("/");
  const clienteEndereco=[o.cliente_logradouro,o.cliente_numero,o.cliente_complemento,o.cliente_bairro].filter(Boolean).join(", ");
  const previsao="8 dias úteis a partir do início da produção, após aprovação do layout e confirmação da entrada. Domingos e feriados não são dias úteis.";
  const dadosWhatsapp=(whatsapp as any).rows?.[0]?.dados_coletados??{};
  const equipeWhatsapp=String(
    dadosWhatsapp?.equipe_empresa??dadosWhatsapp?.equipe??dadosWhatsapp?.time??dadosWhatsapp?.empresa??""
  ).trim();
  const equipeEmpresa=String(o.equipe_empresa||o.cliente_equipe_empresa||equipeWhatsapp||"-").trim();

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
  const totalLiquido=Number(o.valor_total||0)-Number(o.desconto_total||0);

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

  const pagamento="PIX: 60% de entrada para iniciar a produção e 40% restantes antes da entrega ou retirada. Cartão de crédito: até 3x sem juros. A produção só começa após a confirmação da entrada e o material só é liberado com o pedido integralmente quitado.";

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
  .bar.title .budget-title{width:100%;text-align:center}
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
  .payment{table-layout:fixed}
  .payment td,.payment th{height:28px}
  .payment th:nth-child(1),.payment td:nth-child(1){width:16%}
  .payment th:nth-child(2),.payment td:nth-child(2){width:18%}
  .payment th:nth-child(3),.payment td:nth-child(3){width:66%}
  .payment td.value{text-align:right;font-weight:400;white-space:nowrap}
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
    font-size:9px;
  }
  .policy-note+.policy-note{margin-top:10px}
  .policy-title{font-weight:800;margin-bottom:3px}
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
    <span class="budget-title">ORÇAMENTO Nº ${esc(o.numero)}</span>
    <span class="budget-date">${dataBR(o.data_criacao)}</span>
  </div>

  <div class="bar delivery-bar"><strong>PREVISÃO DE ENTREGA:</strong>&nbsp;<span>${previsao}</span></div>

  <div class="inline-row">
    <b>NOME DA EQUIPE:</b>
    <span>${esc(equipeEmpresa)}</span>
  </div>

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
        <td class="num">${numero(totalBruto)}</td>
        <td class="num">${totalDesconto>0?numero(totalDesconto):"0,00"}</td>
        <td class="num">${numero(totalLiquido)}</td>
      </tr>
    </tbody>
  </table>

  <div class="summary">
    <div></div>
    <div class="summary-right">
      <div><span>PRODUTOS:</span><span>${moeda(totalBruto)}</span></div>
      <div><span>DESCONTOS:</span><span>${moeda(totalDesconto)}</span></div>
      <div><span>TOTAL:</span><span>${moeda(totalLiquido)}</span></div>
    </div>
  </div>

  ${descricaoWhatsapp?`<div class="section-title">DESCRIÇÃO</div>
  <div class="description-box">${esc(descricaoWhatsapp)}</div>`:""}

  <div class="section-title">DADOS DO PAGAMENTO</div>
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

  ${o.observacoes?`<div class="obs"><b>OBSERVAÇÕES:</b> ${esc(o.observacoes)}</div>`:""}

  ${!tamanhosInformados?`<div class="policy-note"><div class="policy-title">OBSERVAÇÃO SOBRE TAMANHOS</div>${esc(observacaoTamanhos)}</div>`:""}

  <div class="policy-note"><div class="policy-title">FRETE / ENVIO</div>${esc(observacaoFrete)}</div>

  <div class="signature"><span>Assinatura do cliente</span></div>

  <div class="footer">Orçamento emitido pelo sistema Fábrica dos Coletes</div>
</div>
</body>
</html>`;

  let browser:any=null;
  try{
    browser=await puppeteer.launch({
      executablePath:process.env.CHROME_PATH||"/usr/bin/chromium",
      headless:true,
      args:["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage"]
    });
    const page=await browser.newPage();
    await page.setContent(html,{waitUntil:"networkidle0"});
    const pdf=await page.pdf({
      format:"A4",
      printBackground:true,
      margin:{top:"8mm",right:"8mm",bottom:"8mm",left:"8mm"}
    });
    return new Response(pdf as any,{
      headers:{
        "Content-Type":"application/pdf",
        "Content-Disposition":`inline; filename="orcamento-${o.numero}.pdf"`,
        "Cache-Control":"no-store"
      }
    });
  }finally{
    if(browser)await browser.close().catch(()=>{});
  }
}
