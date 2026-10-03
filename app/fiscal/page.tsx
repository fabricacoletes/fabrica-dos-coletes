"use client";

import { useEffect, useMemo, useState } from "react";

import AppShell from "@/components/ui/AppShell";
type Documento = {
  id:string; processo_id:string; tipo:string; status:string; provedor:string;
  numero_externo:string|null; chave_acesso:string|null; protocolo:string|null;
  valor_total:string|number; motivo_erro:string|null; criado_em:string;
  processo_numero:number; cliente_nome:string|null;
};

type Venda = {
  id:string; numero:number; valor_total:string|number; status:string|null;
  status_financeiro:string|null; cliente_nome:string|null;
};

export default function FiscalPage(){
  const [documentos,setDocumentos]=useState<Documento[]>([]);
  const [vendas,setVendas]=useState<Venda[]>([]);
  const [busca,setBusca]=useState("");
  const [config,setConfig]=useState<any>({provedor:"GENERIC",ambiente:"HOMOLOGACAO",conectado:false});
  const [modal,setModal]=useState(false);
  const [processoId,setProcessoId]=useState("");
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  async function carregar(){
    const [fiscal,conf]=await Promise.all([
      fetch("/api/fiscal",{cache:"no-store"}).then(r=>r.json()),
      fetch("/api/fiscal/configuracao",{cache:"no-store"}).then(r=>r.json())
    ]);
    setDocumentos(fiscal.documentos??[]);
    setVendas(fiscal.vendas??[]);
    setConfig(conf??{});
  }

  useEffect(()=>{carregar()},[]);

  async function criar(){
    if(!processoId)return;
    setSalvando(true);setErro("");

    const r=await fetch("/api/fiscal",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({processo_id:processoId})
    });
    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      setErro(d.erro??"Não foi possível criar o rascunho.");
      setSalvando(false);
      return;
    }

    setModal(false);setProcessoId("");setSalvando(false);await carregar();
  }

  async function transmitir(doc:Documento){
    if(!confirm("Transmitir este documento fiscal para o provedor configurado?"))return;

    const r=await fetch("/api/fiscal/"+doc.id+"/transmitir",{method:"POST"});
    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      const faltas=Array.isArray(d.faltas)?"\n\n"+d.faltas.join("\n"):"";
      alert((d.erro??"Não foi possível transmitir.")+faltas);
      await carregar();
      return;
    }

    await carregar();
  }

  const documentosFiltrados=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return documentos;
    return documentos.filter(d=>[d.processo_numero,d.cliente_nome,d.status,d.provedor,d.chave_acesso].filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[documentos,busca]);

  function badge(status:string){
    if(status==="AUTORIZADA")return "badge ok";
    if(["REJEITADA","ERRO"].includes(status))return "badge danger";
    if(status==="TRANSMITINDO"||status==="PROCESSANDO")return "badge partial";
    return "badge off";
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Fiscal</h1>
        <p className="muted">NF-e desacoplada do provedor. O documento é preparado e revisado antes da transmissão.</p>
      </div>
      <button className="primary" onClick={()=>{setErro("");setModal(true)}}>+ Preparar NF-e</button>
    </div>

    <div className="cards">
      <a className="card" href="/fiscal/compras">
        <h3>Notas de Compras / XML</h3>
        <strong>Importar e Conferir</strong>
        <p className="muted">Sugestão automática de produtos com confirmação antes da entrada no estoque.</p>
      </a>
      <div className="card">
        <h3>Provedor</h3>
        <strong>{config.provedor||"GENERIC"}</strong>
        <p className="muted">{config.conectado?"Conectado":"Ainda não conectado"}</p>
      </div>
      <div className="card">
        <h3>Ambiente</h3>
        <strong>{config.ambiente==="PRODUCAO"?"Produção":"Homologação"}</strong>
      </div>
      <div className="card">
        <h3>Rascunhos</h3>
        <strong>{documentos.filter(d=>d.status==="RASCUNHO").length}</strong>
      </div>
    </div>

    {!config.conectado&&<div className="card" style={{marginTop:20}}>
      <strong>Integração fiscal ainda não conectada.</strong>
      <p className="muted">Você já pode preparar os rascunhos. A transmissão ficará bloqueada até conectarmos um provedor pela camada genérica.</p>
    </div>}

    <div className="toolbar" style={{marginTop:24}}>
      <input className="search" placeholder="Buscar por pedido, cliente, status ou chave..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table">
      <table className="data-table"><thead><tr>
        <th>Pedido</th><th>Cliente</th><th>Tipo</th><th>Valor</th><th>Status</th>
        <th>Provedor</th><th>Chave</th><th>Criado em</th><th>Ações</th>
      </tr></thead><tbody>
        {documentosFiltrados.map(d=><tr key={d.id}>
          <td><strong>#{d.processo_numero}</strong></td>
          <td>{d.cliente_nome||"-"}</td>
          <td>NF-e</td>
          <td>{Number(d.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
          <td><span className={badge(d.status)}>{d.status}</span></td>
          <td>{d.provedor}</td>
          <td>{d.chave_acesso||"-"}</td>
          <td>{new Date(d.criado_em).toLocaleString("pt-BR")}</td>
          <td className="actions">
            <a href={"/fiscal/"+d.id}>Revisar</a>
            {d.status==="RASCUNHO"?<button onClick={()=>transmitir(d)}>Transmitir</button>:null}
          </td>
        </tr>)}
        {!documentos.length&&<tr><td colSpan={9} className="empty">Nenhum documento fiscal preparado.</td></tr>}
      </tbody></table>
    </div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(false)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Preparar NF-e</h2><button onClick={()=>setModal(false)}>✕</button></div>

        <label>Venda *
          <select required value={processoId} onChange={e=>setProcessoId(e.target.value)}>
            <option value="">Selecione</option>
            {vendas.map(v=><option key={v.id} value={v.id}>
              #{v.numero} — {v.cliente_nome||"Cliente"} — {Number(v.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}
            </option>)}
          </select>
        </label>

        <p className="muted">Os dados do cliente, produtos e valores serão copiados para um rascunho fiscal independente para revisão antes do envio.</p>

        {erro&&<div className="login-error">{erro}</div>}

        <div className="modal-footer">
          <button onClick={()=>setModal(false)}>Cancelar</button>
          <button className="primary" disabled={!processoId||salvando} onClick={criar}>
            {salvando?"Preparando...":"Criar rascunho"}
          </button>
        </div>
      </div>
    </div>}
  </main></AppShell>
}
