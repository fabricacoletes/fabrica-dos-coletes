import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { COMPANY_LOGO_DATA_URI } from "@/lib/company-logo";
import puppeteer from "puppeteer-core";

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

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const [p,itens,empresa]=await Promise.all([
    db.query(`
      SELECT p.numero,p.data_criacao,p.prazo_dias_uteis,p.observacoes,p.valor_total,p.desconto_total,p.equipe_empresa,
             c.nome AS cliente_nome,c.whatsapp AS cliente_whatsapp,c.email AS cliente_email,
             v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id
      WHERE p.id=$1 AND p.fase='ORCAMENTO' AND p.ativo=true
      LIMIT 1
    `,[id]),
    db.query(`
      SELECT pi.descricao,pi.quantidade,pi.valor_unitario,pi.desconto,pi.subtotal,
             pr.codigo,pr.tamanho,pr.unidade
      FROM processo_itens pi
      LEFT JOIN produtos pr ON pr.id=pi.produto_id
      WHERE pi.processo_id=$1
      ORDER BY pi.id
    `,[id]),
    db.query("SELECT * FROM empresa_configuracao WHERE id=1").catch(()=>({rows:[] as any[]}))
  ]);

  const o=p.rows[0];
  if(!o)return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});

  const emp=(empresa as any).rows?.[0]??{};
  const endereco=[emp.logradouro,emp.numero,emp.bairro,emp.cidade,emp.uf].filter(Boolean).join(", ");
  const rows=itens.rows.map((i:any)=>`
    <tr>
      <td><strong>${esc(i.codigo||"")}</strong></td>
      <td>${esc(i.descricao||"Produto")}${i.tamanho?`<div class="sub">${esc(i.tamanho)}</div>`:""}</td>
      <td class="num">${Number(i.quantidade||0).toLocaleString("pt-BR")}</td>
      <td class="num">${moeda(i.valor_unitario)}</td>
      <td class="num">${moeda(i.subtotal)}</td>
    </tr>`).join("");

  const html=`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<style>
  *{box-sizing:border-box}
  body{font-family:Arial,Helvetica,sans-serif;color:#20242a;margin:0;padding:0;font-size:12px}
  .page{padding:28px 32px}
  .header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:18px;border-bottom:2px solid #111827}
  .logo{width:190px;height:76px;object-fit:contain;object-position:left center}
  .company{text-align:right;max-width:310px;line-height:1.45;color:#525866}
  .company strong{display:block;color:#16191f;font-size:13px}
  .title{margin:24px 0 14px;display:flex;justify-content:space-between;align-items:flex-end}
  .title h1{margin:0;font-size:24px;letter-spacing:-.4px}
  .title .number{font-size:16px;font-weight:700}
  .box{border:1px solid #dfe3e8;border-radius:9px;padding:14px 16px;margin-bottom:16px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 24px}
  .label{font-size:10px;text-transform:uppercase;color:#717784;font-weight:700;margin-bottom:3px}
  .value{font-size:12px;font-weight:700}
  table{width:100%;border-collapse:collapse;margin-top:8px}
  th{background:#f4f6f8;text-align:left;color:#4c5561;font-size:10px;text-transform:uppercase;letter-spacing:.03em}
  th,td{padding:9px 8px;border-bottom:1px solid #e6e9ed;vertical-align:top}
  .num{text-align:right;white-space:nowrap}
  .sub{margin-top:3px;color:#707784;font-size:10px}
  .totals{margin:14px 0 0 auto;width:310px}
  .totals div{display:flex;justify-content:space-between;padding:5px 0}
  .totals .grand{font-size:17px;font-weight:800;border-top:2px solid #111827;margin-top:5px;padding-top:9px}
  .obs{margin-top:20px;padding:13px 15px;background:#f8f9fb;border-radius:8px;line-height:1.5}
  .footer{margin-top:26px;padding-top:12px;border-top:1px solid #e1e5ea;color:#727986;font-size:10px;display:flex;justify-content:space-between}
</style>
</head>
<body>
<div class="page">
  <div class="header">
    <img class="logo" src="${COMPANY_LOGO_DATA_URI}"/>
    <div class="company">
      <strong>${esc(emp.nome_fantasia||emp.razao_social||"")}</strong>
      ${emp.cnpj?`CNPJ: ${esc(emp.cnpj)}<br/>`:""}
      ${endereco?`${esc(endereco)}<br/>`:""}
      ${emp.whatsapp?`WhatsApp: ${esc(emp.whatsapp)}<br/>`:""}
      ${emp.email?esc(emp.email):""}
    </div>
  </div>

  <div class="title">
    <div><div class="label">Proposta comercial</div><h1>Orçamento</h1></div>
    <div class="number">#${esc(o.numero)}</div>
  </div>

  <div class="box grid">
    <div><div class="label">Cliente</div><div class="value">${esc(o.cliente_nome||"-")}</div></div>
    <div><div class="label">Equipe / Empresa</div><div class="value">${esc(o.equipe_empresa||"-")}</div></div>
    <div><div class="label">Data</div><div class="value">${new Date(o.data_criacao).toLocaleDateString("pt-BR")}</div></div>
    <div><div class="label">Prazo</div><div class="value">${o.prazo_dias_uteis?esc(o.prazo_dias_uteis)+" dias úteis":"A combinar"}</div></div>
    <div><div class="label">Vendedor</div><div class="value">${esc(o.vendedor_nome||"-")}</div></div>
    <div><div class="label">WhatsApp</div><div class="value">${esc(o.cliente_whatsapp||"-")}</div></div>
  </div>

  <table>
    <thead><tr><th>Código</th><th>Produto</th><th class="num">Qtd.</th><th class="num">Unitário</th><th class="num">Subtotal</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="totals">
    ${Number(o.desconto_total||0)>0?`<div><span>Desconto</span><strong>-${moeda(o.desconto_total)}</strong></div>`:""}
    <div class="grand"><span>Total</span><span>${moeda(o.valor_total)}</span></div>
  </div>

  ${o.observacoes?`<div class="obs"><div class="label">Observações</div>${esc(o.observacoes)}</div>`:""}

  <div class="footer">
    <span>Orçamento #${esc(o.numero)}</span>
    <span>Documento gerado pelo sistema</span>
  </div>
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
      margin:{top:"10mm",right:"10mm",bottom:"10mm",left:"10mm"}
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
