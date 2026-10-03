"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";

export default function WhatsappPage(){
  const [config,setConfig]=useState<any>(null);
  const [conversas,setConversas]=useState<any[]>([]);
  const [selecionada,setSelecionada]=useState<any>(null);
  const [mensagens,setMensagens]=useState<any[]>([]);
  const [busca,setBusca]=useState("");
  const [texto,setTexto]=useState("");
  const [enviando,setEnviando]=useState(false);
  const [diagnostico,setDiagnostico]=useState<any>(null);
  const [testando,setTestando]=useState(false);

  async function carregarConversas(){
    const r=await fetch("/api/whatsapp/conversas",{cache:"no-store"});
    const d=await r.json();
    setConversas(d.conversas??[]);
  }

  async function abrir(id:string){
    const r=await fetch("/api/whatsapp/conversas/"+id,{cache:"no-store"});
    const d=await r.json();
    if(!r.ok)return;
    setSelecionada(d.conversa);
    setMensagens(d.mensagens??[]);
    await carregarConversas();
  }

  useEffect(()=>{
    let ativo=true;

    async function atualizar(){
      const [cfg,conv]=await Promise.all([
        fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(r=>r.json()),
        fetch("/api/whatsapp/conversas",{cache:"no-store"}).then(r=>r.json())
      ]);
      if(!ativo)return;
      setConfig(cfg);
      setConversas(conv.conversas??[]);

      if(selecionada?.id){
        const r=await fetch("/api/whatsapp/conversas/"+selecionada.id,{cache:"no-store"});
        const d=await r.json().catch(()=>null);
        if(ativo&&r.ok&&d){
          setSelecionada(d.conversa);
          setMensagens(d.mensagens??[]);
        }
      }
    }

    atualizar();
    const timer=setInterval(atualizar,3000);
    return ()=>{ativo=false;clearInterval(timer)};
  },[selecionada?.id]);

  const filtradas=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return conversas;
    return conversas.filter(c=>[
      c.nome,c.cliente_nome,c.wa_id,c.equipe_empresa,c.processo_numero,c.ultima_mensagem
    ].filter(Boolean).some(x=>String(x).toLowerCase().includes(q)));
  },[busca,conversas]);

  async function enviar(e:FormEvent){
    e.preventDefault();
    if(!selecionada||!texto.trim())return;
    setEnviando(true);
    const r=await fetch("/api/whatsapp/conversas/"+selecionada.id+"/mensagens",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({texto:texto.trim()})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível enviar.");setEnviando(false);return}
    setTexto("");setEnviando(false);await abrir(selecionada.id);
  }

  async function testarIntegracao(){
    setTestando(true);
    const r=await fetch("/api/whatsapp/diagnostico",{cache:"no-store"});
    const d=await r.json().catch(()=>({ok:false,erro:"Falha ao testar integração."}));
    setDiagnostico(d);
    setTestando(false);
  }

  async function modo(modo_atendimento:string){
    if(!selecionada)return;
    await fetch("/api/whatsapp/conversas/"+selecionada.id,{
      method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({modo_atendimento})
    });
    await abrir(selecionada.id);
  }

  return <AppShell title="Painel de Controle">
    <main className="content standalone bs-page whatsapp-page">
      <div className="page-head bs-page-head">
        <div>
          <h1>WhatsApp / Atendimentos</h1>
          <p className="muted">IA 24h · humano Seg–Sex 08:00–18:00 · Sáb 08:00–14:00</p>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center"}}>
          <button className="button-secondary" onClick={testarIntegracao} disabled={testando}>
            {testando?"Testando...":"Testar integração"}
          </button>
          <div className={config?.conectado?"badge ok":"badge partial"}>
            {config?.conectado?"Meta conectada":"Aguardando Meta"}
          </div>
        </div>
      </div>

      {diagnostico?<div className={"wa-diagnostic "+(diagnostico.ok?"ok":"warn")}>
        <strong>{diagnostico.ok?"Integração validada":"Integração precisa de atenção"}</strong>
        <span>Meta: {diagnostico.meta?.ok?"OK":diagnostico.meta?.erro||"falhou"}</span>
        <span>OpenAI: {diagnostico.openai?.ok?"OK ("+diagnostico.openai?.modelo+")":diagnostico.openai?.erro||"falhou"}</span>
        <span>Banco: {diagnostico.banco?.ok?"OK":"falhou"}</span>
        <span>Webhook: {diagnostico.webhook?.verify_token&&diagnostico.webhook?.app_secret?"protegido":"incompleto"}</span>
      </div>:null}

      <div className="whatsapp-shell">
        <section className="wa-list">
          <div className="wa-list-head">
            <strong>Atendimentos</strong>
            <span>{filtradas.length}</span>
          </div>
          <div className="wa-search">
            <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Buscar cliente, pedido ou telefone..."/>
          </div>
          <div className="wa-thread-list">
            {filtradas.map(c=><button key={c.id} className={"wa-thread "+(selecionada?.id===c.id?"active":"")} onClick={()=>abrir(c.id)}>
              <div className="wa-avatar">{String(c.nome||c.cliente_nome||"C").slice(0,1).toUpperCase()}</div>
              <div className="wa-thread-main">
                <div><strong>{c.cliente_nome||c.nome||c.wa_id}</strong><small>{c.ultima_mensagem_em?new Date(c.ultima_mensagem_em).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}):""}</small></div>
                <span>{c.processo_numero?"#"+c.processo_numero+" · ":""}{c.ultima_mensagem||"Sem mensagens"}</span>
              </div>
              {Number(c.nao_lidas||0)>0?<b className="wa-unread">{c.nao_lidas}</b>:null}
            </button>)}
            {!filtradas.length?<div className="dashboard-empty">Nenhuma conversa recebida ainda.</div>:null}
          </div>
        </section>

        <section className="wa-chat">
          {selecionada?<>
            <header className="wa-chat-head">
              <div>
                <strong>{selecionada.cliente_nome||selecionada.nome||selecionada.wa_id}</strong>
                <span>{selecionada.wa_id}{selecionada.processo_numero?" · Pedido #"+selecionada.processo_numero:""}</span>
              </div>
              <div className="wa-mode">
                <button className={selecionada.modo_atendimento==="IA"?"active":""} onClick={()=>modo("IA")}>IA</button>
                {selecionada.modo_atendimento==="AGUARDANDO"?<span className="wa-waiting">Aguardando</span>:null}
                <button className={selecionada.modo_atendimento==="HUMANO"?"active":""} onClick={()=>modo("HUMANO")}>Humano</button>
              </div>
            </header>

            {selecionada.erro_ia?<div className="wa-ai-error">
              <strong>IA precisa de atenção</strong>
              <span>{selecionada.erro_ia}</span>
            </div>:null}
            <div className="wa-messages">
              {mensagens.map(m=><div key={m.id} className={"wa-msg "+(m.direcao==="SAIDA"?"out":"in")}>
                {m.nome_arquivo?<small>📎 {m.nome_arquivo}</small>:null}
                {m.texto?<div>{m.texto}</div>:null}
                {!m.texto&&m.tipo!=="TEXT"?<div>[{m.tipo}]</div>:null}
                <time>{new Date(m.criado_em).toLocaleString("pt-BR",{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"2-digit"})}</time>
              </div>)}
              {!mensagens.length?<div className="dashboard-empty">Sem mensagens nesta conversa.</div>:null}
            </div>

            <form className="wa-compose" onSubmit={enviar}>
              <input value={texto} onChange={e=>setTexto(e.target.value)} placeholder="Digite uma mensagem..." />
              <button className="primary" disabled={enviando||!texto.trim()}>{enviando?"Enviando...":"Enviar"}</button>
            </form>
          </>:<div className="wa-empty-chat"><strong>Selecione uma conversa</strong><span>As mensagens aparecerão aqui.</span></div>}
        </section>

        <aside className="wa-context">
          {selecionada?<>
            <div className="wa-context-block">
              <h3>Cliente</h3>
              <strong>{selecionada.cliente_nome||selecionada.nome||"Não identificado"}</strong>
              <span>{selecionada.whatsapp||selecionada.wa_id}</span>
              {selecionada.email?<span>{selecionada.email}</span>:null}
            </div>

            <div className="wa-context-block">
              <h3>Pedido</h3>
              {selecionada.processo_numero?<>
                <strong>#{selecionada.processo_numero}</strong>
                <span>{selecionada.equipe_empresa||"Sem equipe"}</span>
                <span>Status: {selecionada.processo_status||"-"}</span>
                <span>Financeiro: {selecionada.status_financeiro||"-"}</span>
              </>:<span>Nenhum pedido vinculado.</span>}
            </div>

            {selecionada.aguardando_humano?<div className="wa-context-block">
              <h3>Fila humana</h3>
              <strong>Aguardando atendimento</strong>
              {selecionada.motivo_humano?<span>{selecionada.motivo_humano}</span>:null}
            </div>:null}

            <div className="wa-context-block">
              <h3>Resumo da IA</h3>
              <p>{selecionada.resumo_ia||"A IA ainda não gerou um resumo desta conversa."}</p>
            </div>

            <div className="wa-context-block">
              <h3>Dados coletados</h3>
              {selecionada.dados_coletados&&Object.keys(selecionada.dados_coletados).length
                ?Object.entries(selecionada.dados_coletados).map(([k,v])=><div className="wa-data-row" key={k}><span>{k.replaceAll("_"," ")}</span><strong>{String(v)}</strong></div>)
                :<span>Nenhum dado estruturado ainda.</span>}
            </div>
          </>:<div className="dashboard-empty">Dados do cliente e do pedido aparecerão aqui.</div>}
        </aside>
      </div>
    </main>
  </AppShell>
}
