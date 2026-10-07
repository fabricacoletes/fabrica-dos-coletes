"use client";

import { useEffect, useMemo, useState } from "react";

import AppShell from "@/components/ui/AppShell";
import KpiCard from "@/components/ui/KpiCard";
function csvEscape(v:any){
  const s=String(v??"");
  return '"' + s.replaceAll('"','""') + '"';
}

function baixarCsv(nome:string, linhas:any[], colunas:{key:string;label:string}[]){
  const cab=colunas.map(c=>csvEscape(c.label)).join(";");
  const corpo=linhas.map(l=>colunas.map(c=>csvEscape(l[c.key])).join(";")).join("\n");
  const blob=new Blob(["\uFEFF"+cab+"\n"+corpo],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;a.download=nome;a.click();
  URL.revokeObjectURL(url);
}

export default function RelatoriosPage(){
  const hoje=new Date();
  const primeiro=new Date(hoje.getFullYear(),hoje.getMonth(),1);
  const [inicio,setInicio]=useState(primeiro.toISOString().slice(0,10));
  const [fim,setFim]=useState(hoje.toISOString().slice(0,10));
  const [dados,setDados]=useState<any>({vendas:[],produtos:[],estoque:[],financeiro:{},fiscal:{},clientes:{}});

  async function carregar(){
    const ini=new Date(inicio+"T00:00:00").toISOString();
    const fimExc=new Date(new Date(fim+"T00:00:00").getTime()+86400000).toISOString();
    const q=new URLSearchParams({inicio:ini,fim:fimExc});
    const r=await fetch("/api/relatorios?"+q.toString(),{cache:"no-store"});
    setDados(await r.json());
  }

  useEffect(()=>{carregar()},[inicio,fim]);

  const resumo=useMemo(()=>{
    const vendas=(dados.vendas??[]).filter((v:any)=>v.fase==="VENDA"&&v.status!=="CANCELADA");
    const faturamento=vendas.reduce((s:number,v:any)=>s+Number(v.valor_total||0),0);
    const recebido=vendas.reduce((s:number,v:any)=>s+Number(v.valor_pago||0),0);
    return {vendas:vendas.length,faturamento,recebido};
  },[dados]);

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page reports-page">
    <div className="page-head bs-page-head">
      <div><h1>Relatórios</h1><p className="muted">Vendas, produtos, estoque, financeiro e fiscal.</p></div>
    </div>

    <div className="reports-filter-card">
      <div className="reports-filter-grid">
        <label>De <input type="date" value={inicio} onChange={e=>setInicio(e.target.value)}/></label>
        <label>Até <input type="date" value={fim} onChange={e=>setFim(e.target.value)}/></label>
        <button type="button" className="button-secondary" onClick={()=>{const h=new Date();const p=new Date(h.getFullYear(),h.getMonth(),1);setInicio(p.toISOString().slice(0,10));setFim(h.toISOString().slice(0,10))}}>Limpar</button>
        <button type="button" className="primary" onClick={carregar}>Buscar</button>
      </div>
    </div>

    <div className="bp-kpi-grid reports-kpis">
      <KpiCard label="Vendas no Período" value={resumo.vendas} tone="primary" icon="sales"/>
      <KpiCard label="Valor Vendido" value={resumo.faturamento.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})} tone="success" icon="cash"/>
      <KpiCard label="Valor Recebido" value={resumo.recebido.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})} tone="accent" icon="receive"/>
      <KpiCard label="Clientes Ativos" value={dados.clientes?.ativos??0} tone="secondary" icon="users"/>
      <KpiCard label="Entradas no Caixa" value={Number(dados.financeiro?.entradas||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})} tone="success" icon="receive"/>
      <KpiCard label="Saídas do Caixa" value={Number(dados.financeiro?.saidas||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})} tone="danger" icon="pay"/>
    </div>

    <section className="report-section">
    <div className="report-section-head">
      <h2>Vendas e orçamentos</h2>
      <button onClick={()=>baixarCsv("relatorio-vendas.csv",dados.vendas??[],[
        {key:"numero",label:"Numero"},{key:"fase",label:"Fase"},{key:"cliente_nome",label:"Cliente"},
        {key:"equipe_empresa",label:"Equipe"},{key:"vendedor_nome",label:"Vendedor"},
        {key:"status",label:"Status"},{key:"status_financeiro",label:"Status financeiro"},
        {key:"valor_total",label:"Valor total"},{key:"valor_pago",label:"Valor pago"},
        {key:"data_fechamento",label:"Fechamento"},{key:"data_prevista_entrega",label:"Entrega prevista"}
      ])} className="button-secondary report-export">Exportar CSV</button>
    </div>
    <div className="table-wrap mobile-cards-table report-table-scroll"><table className="data-table"><thead><tr>
      <th>Nº</th><th>Fase</th><th>Cliente</th><th>Equipe</th><th>Vendedor</th><th>Status</th><th>Financeiro</th><th>Valor</th>
    </tr></thead><tbody>
      {(dados.vendas??[]).map((v:any)=><tr key={v.numero}>
        <td>#{v.numero}</td><td>{v.fase}</td><td>{v.cliente_nome||"-"}</td><td>{v.equipe_empresa||"-"}</td>
        <td>{v.vendedor_nome||"-"}</td><td>{v.status||"-"}</td><td>{v.status_financeiro||"-"}</td>
        <td>{Number(v.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
      </tr>)}
    </tbody></table></div>
    </section>

    <div className="reports-lower-grid">
    <section className="report-section">
    <div className="report-section-head">
      <h2>Produtos vendidos</h2>
      <button onClick={()=>baixarCsv("relatorio-produtos.csv",dados.produtos??[],[
        {key:"codigo",label:"Codigo"},{key:"nome",label:"Produto"},
        {key:"quantidade_vendida",label:"Quantidade"},{key:"valor_vendido",label:"Valor vendido"}
      ])} className="button-secondary report-export">Exportar CSV</button>
    </div>
    <div className="table-wrap mobile-cards-table report-table-scroll"><table className="data-table"><thead><tr>
      <th>Código</th><th>Produto</th><th>Quantidade</th><th>Valor vendido</th>
    </tr></thead><tbody>
      {(dados.produtos??[]).map((p:any)=><tr key={(p.codigo||"")+"-"+p.nome}>
        <td>{p.codigo||"-"}</td><td>{p.nome||"-"}</td><td>{Number(p.quantidade_vendida||0).toLocaleString("pt-BR")}</td>
        <td>{Number(p.valor_vendido||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
      </tr>)}
    </tbody></table></div>
    </section>

    <section className="report-section">
    <div className="report-section-head">
      <h2>Estoque atual</h2>
      <button onClick={()=>baixarCsv("relatorio-estoque.csv",dados.estoque??[],[
        {key:"codigo",label:"Codigo"},{key:"nome",label:"Produto"},{key:"unidade",label:"Unidade"},
        {key:"quantidade_atual",label:"Estoque atual"},{key:"atualizado_em",label:"Ultima atualizacao"}
      ])} className="button-secondary report-export">Exportar CSV</button>
    </div>
    <div className="table-wrap mobile-cards-table report-table-scroll"><table className="data-table"><thead><tr>
      <th>Código</th><th>Produto</th><th>Unidade</th><th>Estoque atual</th>
    </tr></thead><tbody>
      {(dados.estoque??[]).map((p:any)=><tr key={p.codigo}>
        <td>{p.codigo}</td><td>{p.nome}</td><td>{p.unidade||"UN"}</td><td>{Number(p.quantidade_atual||0).toLocaleString("pt-BR")}</td>
      </tr>)}
    </tbody></table></div>
    </section>
    </div>

    <section className="report-section reports-fiscal-section">
      <div className="report-section-head"><h2>Fiscal</h2></div>
    <div className="bp-kpi-grid reports-fiscal-kpis">
      <KpiCard label="Documentos" value={dados.fiscal?.total??0} tone="primary" icon="file"/>
      <KpiCard label="Rascunhos" value={dados.fiscal?.rascunhos??0} tone="secondary" icon="file"/>
      <KpiCard label="Autorizadas" value={dados.fiscal?.autorizadas??0} tone="success" icon="check"/>
      <KpiCard label="Erros / Rejeições" value={dados.fiscal?.erros??0} tone="danger" icon="error"/>
    </div>
    </section>
  </main></AppShell>
}
