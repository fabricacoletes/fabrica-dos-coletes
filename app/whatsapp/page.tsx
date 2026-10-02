"use client";

import { useEffect, useState } from "react";
import AppShell from "@/components/ui/AppShell";

export default function WhatsappPage(){
  const [config,setConfig]=useState<any>(null);
  const [respostas,setRespostas]=useState<any[]>([]);

  useEffect(()=>{
    Promise.all([
      fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(r=>r.json()),
      fetch("/api/whatsapp/respostas",{cache:"no-store"}).then(r=>r.json())
    ]).then(([cfg,resp])=>{
      setConfig(cfg);
      setRespostas(resp.respostas??[]);
    }).catch(()=>{
      setConfig(null);
      setRespostas([]);
    });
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

      <div className="dashboard-grid" style={{marginTop:18}}>
        <div className="bp-panel">
          <div className="bp-panel-head"><h2>Automação da IA</h2></div>
          <div style={{padding:16,display:"grid",gap:12}}>
            <div>
              <strong>Coleta de informações</strong>
              <p className="muted">A IA mantém a conversa ativa 24h, coleta dados do pedido e organiza as informações para o atendimento humano.</p>
            </div>
            <div>
              <strong>Arquivos recebidos</strong>
              <p className="muted">Comprovantes são classificados como pagamento; artes, logos e layouts são classificados como layout e vinculados ao pedido.</p>
            </div>
          </div>
        </div>

        <div className="bp-panel">
          <div className="bp-panel-head"><h2>Respostas automáticas</h2></div>
          <div style={{padding:16,display:"grid",gap:12}}>
            {respostas.map(r=><div key={r.id} className="card" style={{boxShadow:"none",margin:0}}>
              <strong>{r.nome}</strong>
              <p className="muted" style={{whiteSpace:"pre-line"}}>{r.texto}</p>
              <div className="muted">Gatilhos: {(r.gatilhos??[]).join(", ")}</div>
            </div>)}
            {!respostas.length?<div className="dashboard-empty">Nenhuma resposta automática cadastrada.</div>:null}
          </div>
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
