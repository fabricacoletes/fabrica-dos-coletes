"use client";

import { FormEvent, useEffect, useState } from "react";
import ThemeControl from "@/components/ThemeControl";
import AppShell from "@/components/ui/AppShell";

export default function ConfiguracoesPage(){
  const [prazo,setPrazo]=useState("");
  const [prazoSalvando,setPrazoSalvando]=useState(false);
  const [prazoMensagem,setPrazoMensagem]=useState("");
  const [prazoErro,setPrazoErro]=useState("");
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

  async function carregarPrazo(){
    try{
      const r=await fetch("/api/configuracoes/prazo-entrega",{cache:"no-store"});
      const d=await r.json();
      if(!r.ok)throw new Error(d.erro||"Não foi possível carregar o prazo.");
      setPrazo(String(d.prazo_entrega_dias_uteis));
    }catch(error:any){setPrazoErro(error?.message||"Não foi possível carregar o prazo.");}
  }
  async function salvarPrazo(e:FormEvent){
    e.preventDefault();setPrazoMensagem("");setPrazoErro("");
    const n=Number(prazo);
    if(!prazo.trim()||!Number.isInteger(n)||n<1||n>365){setPrazoErro("Informe um número inteiro entre 1 e 365 dias úteis.");return;}
    setPrazoSalvando(true);
    try{
      const r=await fetch("/api/configuracoes/prazo-entrega",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({prazo_entrega_dias_uteis:n})});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Não foi possível salvar o prazo.");
      setPrazo(String(d.prazo_entrega_dias_uteis));
      setPrazoMensagem("Prazo atualizado para os PDFs gerados a partir de agora.");
    }catch(error:any){setPrazoErro(error?.message||"Não foi possível salvar o prazo.");}
    finally{setPrazoSalvando(false);}
  }

  useEffect(()=>{carregar();carregarPrazo()},[]);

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

    <section className="bp-panel config-info-panel"><h2>Aparência</h2><p>Escolha o tema deste usuário neste navegador.</p><ThemeControl/></section>
    <div className="summary-strip config-summary">
      <div>
        <span>Saldo Inicial do Caixa</span>
        <strong>{Number(saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
        <button type="button" className="button-secondary config-kpi-edit" onClick={abrirEdicao} data-ui-action="neutral">Editar</button>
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
      <h2>Prazo de entrega</h2>
      <p className="muted">Prazo informado no PDF do orçamento, contado a partir da aprovação do layout.</p>
      <form onSubmit={salvarPrazo}>
        <label htmlFor="prazo-entrega">Prazo de entrega (em dias úteis):</label>
        <input id="prazo-entrega" type="number" min="1" max="365" step="1" required value={prazo} onChange={e=>setPrazo(e.target.value)} style={{display:"block",maxWidth:180,margin:"8px 0 12px"}} />
        <button type="submit" className="primary" disabled={prazoSalvando} data-ui-action="neutral">{prazoSalvando?"Salvando...":"Salvar prazo"}</button>
      </form>
      {prazoMensagem&&<div className="badge ok" role="status">{prazoMensagem}</div>}
      {prazoErro&&<div className="login-error" role="alert">{prazoErro}</div>}
    </div>

    <div className="bp-panel config-info-panel">
      <h2>Armazenamento</h2>
      <p className="muted">Consulte a utilização do volume Web no Railway, veja quais pastas ocupam mais espaço e analise os arquivos temporários sem afetar sessões do WhatsApp ou documentos dos clientes.</p>
      <a href="/configuracoes/armazenamento" className="button-secondary" style={{display:"inline-flex",alignItems:"center",gap:8,textDecoration:"none",marginTop:12}} data-ui-action="neutral">Armazenamento →</a>
    </div>

    {modalEditar?<div className="modal-backdrop" onMouseDown={()=>setModalEditar(false)}>
      <div className="modal config-edit-modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Editar Saldo Inicial do Caixa</h2>
            <p className="muted">Digite o novo valor que será usado como base do caixa.</p>
          </div>
          <button type="button" onClick={()=>setModalEditar(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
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
            <button type="button" onClick={()=>setModalEditar(false)} data-ui-action="neutral">Cancelar</button>
            <button className="primary" type="submit" disabled={salvando} data-ui-action="neutral">
              {salvando?"Salvando...":"Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>:null}
  </main></AppShell>
}

