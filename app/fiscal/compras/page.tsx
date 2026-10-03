"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

import AppShell from "@/components/ui/AppShell";
type Compra={
  id:string;numero_nfe:string|null;serie:string|null;data_emissao:string|null;
  fornecedor_nome:string|null;fornecedor_cnpj:string|null;fornecedor_cadastrado:string|null;
  valor_total:string|number;status:string;importado_em:string;confirmado_em:string|null;
};

export default function ComprasXmlPage(){
  const [compras,setCompras]=useState<Compra[]>([]);
  const [busca,setBusca]=useState("");
  const [file,setFile]=useState<File|null>(null);
  const [erro,setErro]=useState("");
  const [mensagem,setMensagem]=useState("");
  const [enviando,setEnviando]=useState(false);

  async function carregar(){
    const r=await fetch("/api/fiscal/compras-xml",{cache:"no-store"});
    const d=await r.json();
    setCompras(d.compras??[]);
  }

  useEffect(()=>{carregar()},[]);

  const comprasFiltradas=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return compras;
    return compras.filter(c=>[c.numero_nfe,c.fornecedor_nome,c.fornecedor_cnpj,c.fornecedor_cadastrado,c.status].filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[compras,busca]);

  async function importar(e:FormEvent){
    e.preventDefault();
    if(!file)return;
    setEnviando(true);setErro("");setMensagem("");

    const fd=new FormData();fd.set("xml",file);
    const r=await fetch("/api/fiscal/compras-xml",{method:"POST",body:fd});
    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      setErro(d.erro??"Não foi possível importar o XML.");
      setEnviando(false);return;
    }

    setMensagem("XML importado. Revise os vínculos antes da entrada no estoque.");
    setFile(null);setEnviando(false);await carregar();
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <a href="/fiscal">← Voltar ao Fiscal</a>
        <h1 style={{marginTop:10}}>Notas de compras / XML</h1>
        <p className="muted">O sistema sugere os produtos, mas a entrada no estoque só acontece após conferência.</p>
      </div>
    </div>

    <div className="card">
      <h2>Importar XML de NF-e</h2>
      <form onSubmit={importar}>
        <label>Arquivo XML
          <input type="file" accept=".xml,text/xml,application/xml" onChange={e=>setFile(e.target.files?.[0]??null)}/>
        </label>
        {erro&&<div className="login-error" style={{marginTop:12}}>{erro}</div>}
        {mensagem&&<div className="badge ok" style={{marginTop:12}}>{mensagem}</div>}
        <div className="modal-footer">
          <button className="primary" type="submit" disabled={!file||enviando}>{enviando?"Importando...":"Importar XML"}</button>
        </div>
      </form>
    </div>

    <div className="summary-strip" style={{marginTop:18}}>
      <div><span>XMLs Importados</span><strong>{compras.length}</strong></div>
      <div><span>Aguardando Conferência</span><strong>{compras.filter(c=>c.status!=="CONFIRMADA").length}</strong></div>
      <div><span>Confirmadas</span><strong>{compras.filter(c=>c.status==="CONFIRMADA").length}</strong></div>
      <div><span>Valor Total</span><strong>{compras.reduce((s,c)=>s+Number(c.valor_total||0),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
    </div>

    <h2 style={{marginTop:28}}>XMLs Importados</h2>
    <div className="toolbar">
      <input className="search" placeholder="Buscar por NF-e, fornecedor, CNPJ ou status..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>
    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>NF-e</th><th>Emissão</th><th>Fornecedor</th><th>Valor</th><th>Status</th><th>Importado em</th><th>Ações</th>
    </tr></thead><tbody>
      {comprasFiltradas.map(c=><tr key={c.id}>
        <td>{c.numero_nfe?c.numero_nfe+(c.serie?" / Série "+c.serie:""):"-"}</td>
        <td>{c.data_emissao?new Date(c.data_emissao).toLocaleDateString("pt-BR"):"-"}</td>
        <td>{c.fornecedor_cadastrado||c.fornecedor_nome||c.fornecedor_cnpj||"-"}</td>
        <td>{Number(c.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td><span className={c.status==="CONFIRMADA"?"badge ok":"badge partial"}>{c.status==="CONFIRMADA"?"Confirmada":"Aguardando conferência"}</span></td>
        <td>{new Date(c.importado_em).toLocaleString("pt-BR")}</td>
        <td><a href={"/fiscal/compras/"+c.id}>{c.status==="CONFIRMADA"?"Ver":"Conferir"}</a></td>
      </tr>)}
      {!compras.length&&<tr><td colSpan={7} className="empty">Nenhum XML importado.</td></tr>}
    </tbody></table></div>
  </main></AppShell>
}
