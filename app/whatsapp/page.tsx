"use client";

import { useEffect, useState } from "react";
import AppShell from "@/components/ui/AppShell";

export default function WhatsappPage(){
  const [config,setConfig]=useState<any>(null);

  useEffect(()=>{
    fetch("/api/whatsapp/configuracao",{cache:"no-store"})
      .then(r=>r.json())
      .then(setConfig)
      .catch(()=>setConfig(null));
  },[]);

  return <AppShell title="Painel de Controle">
    <main className="content standalone bs-page">
      <div className="page-head bs-page-head">
        <div>
          <h1>WhatsApp / Atendimentos</h1>
          <p className="muted">Central de atendimento da Fábrica dos Coletes.</p>
        </div>
      </div>

      <div className="cards">
        <div className="card">
          <h3>Número conectado</h3>
          <strong>{config?.numero ?? "+55 71 98831-3337"}</strong>
          <p className="muted">Número definido para integração com a API oficial da Meta.</p>
        </div>

        <div className="card">
          <h3>Atendimento da IA</h3>
          <strong>24 horas</strong>
          <p className="muted">A IA pode receber, organizar e coletar informações a qualquer hora.</p>
        </div>

        <div className="card">
          <h3>Atendimento humano</h3>
          <strong>{config?.atendimento_humano_disponivel ? "Disponível agora" : "Fora do horário"}</strong>
          <p className="muted">Seg–Sex 08:00–18:00 · Sábado 08:00–14:00.</p>
        </div>

        <div className="card">
          <h3>Conexão Meta</h3>
          <strong>{config?.conectado ? "Conectado" : "Aguardando credenciais"}</strong>
          <p className="muted">A estrutura está preparada para WhatsApp Cloud API.</p>
        </div>
      </div>

      <div className="bp-panel" style={{marginTop:18}}>
        <div className="bp-panel-head"><h2>Fila de atendimentos</h2></div>
        <div className="dashboard-empty">
          A interface de conversas será alimentada quando a conexão com a Meta estiver configurada.
        </div>
      </div>
    </main>
  </AppShell>
}
