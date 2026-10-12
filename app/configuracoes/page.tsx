"use client";

import { FormEvent, useEffect, useState } from "react";
import AppShell from "@/components/ui/AppShell";

export default function ConfiguracoesPage(){
  const [saldo,setSaldo]=useState("0");
  const [saldoEdicao,setSaldoEdicao]=useState("0");
  const [modalEditar,setModalEditar]=useState(false);
  const [salvando,setSalvando]=useState(false);
  const [mensagem,setMensagem]=useState("");
  const [erro,setErro]=useState("");

  async function carregar(){
    try{
      const r=await fetch("/api/configuracoes/caixa",{cache:"no-store"});
      const d=await r.json();
      const valor=String(d.saldo_inicial??0);
      setSaldo(valor);
      setSaldoEdicao(valor);
    }catch{
      setErro("Não foi possível carregar as configurações.");
    }
  }

  useEffect(()=>{carregar()},[]);

  function abrirEdicao(){
    setSaldoEdicao(saldo);
    setMensagem("");
    setErro("");
    setModalEditar(true);
  }

  async function salvar(e:FormEvent){
    e.preventDefault();
    setSalvando(true);setMensagem("");setErro("");

    const r=await fetch("/api/configuracoes/caixa",{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({saldo_inicial:Number(saldoEdicao)})
    });

    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      setErro(d.erro??"Não foi possível salvar.");
      setSalvando(false);
      return;
    }

    setSaldo(saldoEdicao);
    setMensagem("Saldo inicial atualizado.");
    setSalvando(false);
    setModalEditar(false);
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Configurações</h1>
        <p className="muted">Parâmetros gerais do sistema.</p>
      </div>
    </div>

    <div className="summary-strip config-summary">
      <div>
        <span>Saldo Inicial do Caixa</span>
        <strong>{Number(saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
        <button type="button" className="button-secondary config-kpi-edit" onClick={abrirEdicao}>Editar</button>
      </div>
    </div>

    <div className="bp-panel config-info-panel">
      <h2>Caixa</h2>
      <p className="muted">
        O saldo inicial funciona como base do caixa. O sistema soma as entradas recebidas
        e desconta os pagamentos realizados.
      </p>
      {mensagem&&<div className="badge ok">{mensagem}</div>}
      {erro&&!modalEditar&&<div className="login-error">{erro}</div>}
    </div>

    <div className="bp-panel config-info-panel">
      <h2>Dados da empresa</h2>
      <p className="muted">Atualize as informações usadas nos documentos do sistema.</p>
      <a href="/configuracoes/empresa" className="button-secondary" style={{display:"inline-flex",marginTop:12,textDecoration:"none"}}>Editar dados da empresa →</a>
    </div>

    <div className="bp-panel config-info-panel">
      <h2>Armazenamento</h2>
      <p className="muted">Consulte a utilização do volume Web no Railway, veja quais pastas ocupam mais espaço e analise os arquivos temporários sem afetar sessões do WhatsApp ou documentos dos clientes.</p>
      <a href="/configuracoes/armazenamento" className="button-secondary" style={{display:"inline-flex",alignItems:"center",gap:8,textDecoration:"none",marginTop:12}}>Armazenamento →</a>
    </div>

    {modalEditar?<div className="modal-backdrop" onMouseDown={()=>setModalEditar(false)}>
      <div className="modal config-edit-modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Editar Saldo Inicial do Caixa</h2>
            <p className="muted">Digite o novo valor que será usado como base do caixa.</p>
          </div>
          <button type="button" onClick={()=>setModalEditar(false)}>✕</button>
        </div>

        <form onSubmit={salvar}>
          <label>Novo valor
            <input
              autoFocus
              type="number"
              step="0.01"
              value={saldoEdicao}
              onChange={e=>setSaldoEdicao(e.target.value)}
            />
          </label>

          {erro&&<div className="login-error" style={{marginTop:12}}>{erro}</div>}

          <div className="modal-footer">
            <button type="button" onClick={()=>setModalEditar(false)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>
              {salvando?"Salvando...":"Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>:null}
  </main></AppShell>
}
