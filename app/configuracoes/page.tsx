"use client";

import { FormEvent, useEffect, useState } from "react";

import AppShell from "@/components/ui/AppShell";
export default function ConfiguracoesPage(){
  const [saldo,setSaldo]=useState("0");
  const [salvando,setSalvando]=useState(false);
  const [mensagem,setMensagem]=useState("");
  const [erro,setErro]=useState("");

  useEffect(()=>{
    fetch("/api/configuracoes/caixa",{cache:"no-store"})
      .then(r=>r.json())
      .then(d=>setSaldo(String(d.saldo_inicial??0)))
      .catch(()=>setErro("Não foi possível carregar as configurações."));
  },[]);

  async function salvar(e:FormEvent){
    e.preventDefault();
    setSalvando(true);setMensagem("");setErro("");

    const r=await fetch("/api/configuracoes/caixa",{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({saldo_inicial:Number(saldo)})
    });

    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      setErro(d.erro??"Não foi possível salvar.");
      setSalvando(false);
      return;
    }

    setMensagem("Saldo inicial atualizado.");
    setSalvando(false);
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Configurações</h1>
        <p className="muted">Parâmetros gerais do sistema.</p>
      </div>
    </div>

    <div className="card" style={{maxWidth:620}}>
      <h2>Caixa</h2>
      <p className="muted">
        O saldo inicial funciona como base do caixa. O sistema soma as entradas recebidas
        e desconta os pagamentos realizados.
      </p>

      <form onSubmit={salvar}>
        <label>Saldo inicial do caixa
          <input
            type="number"
            step="0.01"
            value={saldo}
            onChange={e=>setSaldo(e.target.value)}
            style={{display:"block",width:"100%",marginTop:6}}
          />
        </label>

        {erro&&<div className="login-error" style={{marginTop:12}}>{erro}</div>}
        {mensagem&&<div className="badge ok" style={{marginTop:12}}>{mensagem}</div>}

        <div className="modal-footer">
          <button className="primary" type="submit" disabled={salvando}>
            {salvando?"Salvando...":"Salvar configuração"}
          </button>
        </div>
      </form>
    </div>
  </main></AppShell>
}
