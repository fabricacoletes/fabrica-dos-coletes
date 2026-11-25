"use client";

import { useEffect, useMemo, useState } from "react";

import AppShell from "@/components/ui/AppShell";
import KpiCard from "@/components/ui/KpiCard";
import ActionsMenu from "@/components/ui/ActionsMenu";
import FiscalPreparacao from "@/components/fiscal/FiscalPreparacao";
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

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page fiscal-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Fiscal</h1>
        <p className="muted">Prepare os dados das notas e acompanhe o que falta para emitir pelo sistema.</p>
      </div>
      <div className="page-head-actions">
        <a className="button-secondary" href="/fiscal/compras" data-ui-action="neutral">Notas de Compras / XML</a>
        <button className="primary" onClick={()=>{setErro("");setModal(true)}} data-ui-action="add">+ Preparar NF-e</button>
      </div>
    </div>

    <div className="bp-kpi-grid fiscal-kpi-grid">
      <KpiCard label="Documentos Fiscais" value={documentos.length} tone="primary" icon="file"/>
      <KpiCard label="Rascunhos" value={documentos.filter(d=>d.status==="RASCUNHO").length} tone="secondary" icon="file"/>
      <KpiCard label="Autorizadas" value={documentos.filter(d=>d.status==="AUTORIZADA").length} tone="success" icon="check"/>
      <KpiCard label="Erros / Rejeições" value={documentos.filter(d=>["ERRO","REJEITADA"].includes(d.status)).length} tone="danger" icon="error"/>
    </div>

    <div className={"fiscal-integration-status "+(config.conectado?"connected":"pending")}>
      <div>
        <span>Integração Fiscal</span>
        <strong>{config.conectado?"Conectada":"Não conectada"}</strong>
      </div>
      <div><span>Integração de emissão</span><strong>{config.integracao_disponivel?config.provedor:"Pendente de implementação"}</strong></div>
      <div><span>Ambiente</span><strong>{config.ambiente==="PRODUCAO"?"Produção":"Homologação (testes)"}</strong></div>
      {!config.conectado?<p>Você pode preparar rascunhos, mas a transmissão fica bloqueada até a conexão de um provedor.</p>:null}
    </div>

    <FiscalPreparacao />

    <div className="toolbar bs-toolbar page-filter-bar">
      <div className="search-wrap"><span>⌕</span><input className="search" placeholder="Buscar por pedido, cliente, status ou chave..." value={busca} onChange={e=>setBusca(e.target.value)}/></div>
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")} data-ui-action="neutral">Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())} data-ui-action="neutral">Buscar</button>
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
            <ActionsMenu items={[
              {label:"Revisar",icon:"edit",tone:"primary",href:"/fiscal/"+d.id},
              ...(d.status==="RASCUNHO"&&config.conectado?[{label:"Transmitir",icon:"approve" as const,onClick:()=>transmitir(d)}]:[])
            ]}/>
          </td>
        </tr>)}
        {!documentosFiltrados.length&&<tr><td colSpan={9} className="empty">{busca?"Nenhum documento encontrado para esta busca.":"Nenhum documento fiscal preparado."}</td></tr>}
      </tbody></table>
    </div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(false)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Preparar NF-e</h2><button onClick={()=>setModal(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button></div>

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
          <button onClick={()=>setModal(false)} data-ui-action="neutral">Cancelar</button>
          <button className="primary" disabled={!processoId||salvando} onClick={criar} data-ui-action="add">
            {salvando?"Preparando...":"Criar rascunho"}
          </button>
        </div>
      </div>
    </div>}
  </main></AppShell>
}


