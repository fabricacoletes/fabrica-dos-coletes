"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import AppShell from "@/components/ui/AppShell";

type Evento = {
  id:string; titulo:string; tipo:string|null; data_inicio:string; data_fim:string|null;
  descricao:string|null; origem:string|null; concluido:boolean; cliente_id:string|null;
  processo_id:string|null; cliente_nome:string|null; processo_numero:number|null;
};
type Cliente = {id:string;nome:string};
type Processo = {id:string;numero:number;equipe_empresa:string|null};
type ViewMode = "mes"|"lista";

function pad(n:number){return String(n).padStart(2,"0")}
function keyDate(d:Date){return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())}
function localInputValue(iso:string|null){
  if(!iso)return "";
  const d=new Date(iso);
  return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes());
}
function eventColor(tipo:string|null){
  switch(tipo){
    case "ENTREGA": return "#198754";
    case "PAGAR": return "#dc3545";
    case "RECEBER": return "#0d6efd";
    case "COMPRA_MATERIAL": return "#ffc107";
    case "ARTE": return "#6f42c1";
    case "FOLLOW_UP": return "#fd7e14";
    default: return "#0f7fb1";
  }
}

export default function CalendarioPage(){
  const [eventos,setEventos]=useState<Evento[]>([]);
  const [clientes,setClientes]=useState<Cliente[]>([]);
  const [processos,setProcessos]=useState<Processo[]>([]);
  const [referencia,setReferencia]=useState(()=>new Date());
  const [view,setView]=useState<ViewMode>("mes");
  const [modal,setModal]=useState<"novo"|"editar"|"visualizar"|null>(null);
  const [selecionado,setSelecionado]=useState<Evento|null>(null);
  const [dayModal,setDayModal]=useState<{data:Date;eventos:Evento[]}|null>(null);
  const [form,setForm]=useState<any>({titulo:"",tipo:"MANUAL",data_inicio:"",data_fim:"",descricao:"",cliente_id:"",processo_id:"",concluido:false});
  const [erro,setErro]=useState("");
  const [erroCarregamento,setErroCarregamento]=useState("");
  const sequenciaCarregamento=useRef(0);
  const [salvando,setSalvando]=useState(false);
  const [maxEventos,setMaxEventos]=useState(99);

  const periodo=useMemo(()=>{
    const inicio=new Date(referencia.getFullYear(),referencia.getMonth(),1);
    const fim=new Date(referencia.getFullYear(),referencia.getMonth()+1,1);
    return {inicio,fim};
  },[referencia]);

  async function carregar(signal?:AbortSignal){
    const sequencia=++sequenciaCarregamento.current;
    try{
      const q=new URLSearchParams({inicio:periodo.inicio.toISOString(),fim:periodo.fim.toISOString()});
      const r=await fetch("/api/calendario?"+q.toString(),{cache:"no-store",signal});
      if(!r.ok)throw new Error(r.status===401
        ?"Sua sessão expirou. Entre novamente para consultar o calendário."
        :"Não foi possível carregar os compromissos.");
      const d=await r.json();
      if(!Array.isArray(d.eventos))throw new Error("Resposta inválida ao carregar o calendário.");
      if(signal?.aborted||sequencia!==sequenciaCarregamento.current)return;
      setEventos(d.eventos);
      setClientes(Array.isArray(d.clientes)?d.clientes:[]);
      setProcessos(Array.isArray(d.processos)?d.processos:[]);
      setErroCarregamento("");
    }catch(error){
      if(signal?.aborted||sequencia!==sequenciaCarregamento.current)return;
      setErroCarregamento(error instanceof Error?error.message:"Falha de conexão ao carregar o calendário.");
    }
  }

  useEffect(()=>{
    const controller=new AbortController();
    void carregar(controller.signal);
    return ()=>controller.abort();
  },[periodo.inicio.getTime(),periodo.fim.getTime()]);

  useEffect(()=>{
    function ajustar(){
      const w=window.innerWidth;
      setMaxEventos(w<576?2:w<992?3:99);
    }
    ajustar();
    window.addEventListener("resize",ajustar);
    return ()=>window.removeEventListener("resize",ajustar);
  },[]);

  const mapa=useMemo(()=>{
    const m:Record<string,Evento[]>={};
    for(const e of eventos){
      const k=keyDate(new Date(e.data_inicio));
      (m[k]??=[]).push(e);
    }
    for(const k of Object.keys(m))m[k].sort((a,b)=>+new Date(a.data_inicio)-+new Date(b.data_inicio));
    return m;
  },[eventos]);

  const gruposLista=useMemo(()=>{
    const keys=Object.keys(mapa).sort();
    return keys.map(k=>({data:new Date(k+"T12:00:00"),eventos:mapa[k]}));
  },[mapa]);

  const monthDays=useMemo(()=>{
    const first=new Date(referencia.getFullYear(),referencia.getMonth(),1);
    const mondayIndex=(first.getDay()+6)%7;
    const total=new Date(referencia.getFullYear(),referencia.getMonth()+1,0).getDate();
    const arr:(number|null)[]=[];
    for(let i=0;i<mondayIndex;i++)arr.push(null);
    for(let d=1;d<=total;d++)arr.push(d);
    while(arr.length%7)arr.push(null);
    return arr;
  },[referencia]);

  function novo(data?:Date){
    const d=data?new Date(data):new Date();
    if(data)d.setHours(9,0,0,0);
    setSelecionado(null);setErro("");
    setForm({titulo:"",tipo:"MANUAL",data_inicio:localInputValue(d.toISOString()),data_fim:"",descricao:"",cliente_id:"",processo_id:"",concluido:false});
    setModal("novo");
  }

  function editar(e:Evento){
    setDayModal(null);
    setSelecionado(e);setErro("");
    setForm({titulo:e.titulo,tipo:e.tipo??"MANUAL",data_inicio:localInputValue(e.data_inicio),data_fim:localInputValue(e.data_fim),descricao:e.descricao??"",cliente_id:e.cliente_id??"",processo_id:e.processo_id??"",concluido:e.concluido});
    setModal(e.origem&&e.origem!=="MANUAL"?"visualizar":"editar");
  }

  async function salvar(ev:FormEvent){
    ev.preventDefault();
    if(salvando||modal==="visualizar")return;
    setSalvando(true);setErro("");
    try{
      const url=modal==="editar"&&selecionado?"/api/calendario/"+selecionado.id:"/api/calendario";
      const payload={...form,data_inicio:new Date(form.data_inicio).toISOString(),data_fim:form.data_fim?new Date(form.data_fim).toISOString():null};
      const r=await fetch(url,{method:modal==="editar"?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){setErro(d.erro??"Não foi possível salvar.");return;}
      setModal(null);
      await carregar();
    }catch{
      setErro("Falha de conexão ao salvar ou atualizar o calendário. Confira os dados antes de tentar novamente.");
    }finally{
      setSalvando(false);
    }
  }

  async function excluir(){
    if(!selecionado||salvando||!confirm("Excluir este compromisso?"))return;
    setSalvando(true);setErro("");
    try{
      const r=await fetch("/api/calendario/"+selecionado.id,{method:"DELETE"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){
        setErro(d.erro??"Não foi possível excluir o compromisso.");
        return;
      }
      setModal(null);
      await carregar();
    }catch{
      setErro("Falha de conexão ao excluir o compromisso.");
    }finally{
      setSalvando(false);
    }
  }

  function anterior(){setReferencia(atual=>new Date(atual.getFullYear(),atual.getMonth()-1,1))}
  function proximo(){setReferencia(atual=>new Date(atual.getFullYear(),atual.getMonth()+1,1))}

  const tituloPeriodo=referencia.toLocaleDateString("pt-BR",{month:"long",year:"numeric"});

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page calendar-page">
    <div className="page-head bs-page-head">
      <div><h1>Agenda da Fábrica</h1><p className="muted">Entregas, pagamentos, arte, compras e compromissos da equipe.</p></div>
      <button className="primary bs-primary" onClick={()=>novo()}>＋ Novo Compromisso</button>
    </div>

    {erroCarregamento&&<div className="login-error" role="alert">{erroCarregamento}</div>}
    <div className="calendar-panel">
      <div className="calendar-topline">
        <div className="calendar-nav">
          <button className="icon-button" onClick={anterior}>‹</button>
          <button className="button-secondary" onClick={()=>setReferencia(new Date())}>Hoje</button>
          <button className="icon-button" onClick={proximo}>›</button>
          <strong className="calendar-period">{tituloPeriodo}</strong>
        </div>
        <div className="segmented">
          <button className={view==="mes"?"active":""} onClick={()=>setView("mes")}>Mês</button>
          <button className={view==="lista"?"active":""} onClick={()=>setView("lista")}>Lista</button>
        </div>
      </div>

      {view==="mes"&&<>
        <div className="calendar-grid calendar-head">
          {["SEG.","TER.","QUA.","QUI.","SEX.","SÁB.","DOM."].map(x=><div key={x}>{x}</div>)}
        </div>
        <div className="calendar-grid month-grid">
          {monthDays.map((dia,idx)=>{
            if(!dia)return <div key={idx} className="calendar-cell empty-cell"/>;
            const d=new Date(referencia.getFullYear(),referencia.getMonth(),dia);
            const lista=mapa[keyDate(d)]??[];
            const visiveis=lista.slice(0,maxEventos);
            return <div key={idx} className={"calendar-cell "+(keyDate(d)===keyDate(new Date())?"today":"")}>
              <button className="calendar-day" onClick={()=>novo(d)} title="Novo Compromisso neste dia">{dia}</button>
              <div className="calendar-events">
                {visiveis.map(e=><button
                  key={e.id}
                  className={e.concluido?"calendar-event done":"calendar-event"}
                  style={{backgroundColor:eventColor(e.tipo),color:e.tipo==="COMPRA_MATERIAL"?"#212529":"#fff"}}
                  onClick={()=>editar(e)}
                  title={e.titulo}
                >{e.titulo}</button>)}
                {lista.length>visiveis.length?<button className="more-events" onClick={()=>setDayModal({data:d,eventos:lista})}>+{lista.length-visiveis.length} Eventos</button>:null}
              </div>
            </div>
          })}
        </div>
      </>}

      {view==="lista"&&<div className="agenda-list">
        {gruposLista.map(g=><div className="agenda-day-group" key={keyDate(g.data)}>
          <div className="agenda-day-title">{g.data.toLocaleDateString("pt-BR",{weekday:"long",day:"2-digit",month:"long"})}</div>
          {g.eventos.map(e=><button key={e.id} className="agenda-row" onClick={()=>editar(e)}>
            <div className="agenda-row-main">
              <strong>{e.titulo}</strong>
              <span>
                {new Date(e.data_inicio).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}
                {" · "}{e.cliente_nome||e.tipo||"Compromisso"}
                {e.processo_numero?" · Pedido #"+e.processo_numero:""}
              </span>
            </div>
            <span className={e.concluido?"badge ok":"badge off"}>{e.concluido?"Concluído":"Aberto"}</span>
          </button>)}
        </div>)}
        {!eventos.length?<div className="empty">Nenhum evento neste período.</div>:null}
      </div>}
    </div>

    {dayModal&&<div className="modal-backdrop" onMouseDown={()=>setDayModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <h2>Eventos de {dayModal.data.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long"})}</h2>
          <button onClick={()=>setDayModal(null)}>✕</button>
        </div>
        <div style={{display:"grid",gap:10}}>
          {dayModal.eventos.map(e=><button key={e.id} className="agenda-row" onClick={()=>editar(e)}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <span style={{width:12,height:12,borderRadius:"50%",background:eventColor(e.tipo),flex:"0 0 auto"}}/>
              <div className="agenda-row-main">
                <strong>{e.titulo}</strong>
                <span>{new Date(e.data_inicio).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})} · {e.cliente_nome||e.tipo||"Compromisso"}</span>
              </div>
            </div>
            <span>›</span>
          </button>)}
        </div>
      </div>
    </div>}

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="novo"?"Novo Compromisso":modal==="visualizar"?"Compromisso automático":"Editar compromisso"}</h2><button onClick={()=>setModal(null)}>✕</button></div>
        {modal==="visualizar"&&selecionado?<div style={{display:"grid",gap:12}}>
          <strong>{selecionado.titulo}</strong>
          <p>{new Date(selecionado.data_inicio).toLocaleString("pt-BR")}</p>
          {selecionado.processo_numero?<p>Pedido #{selecionado.processo_numero}</p>:null}
          {selecionado.descricao?<p>{selecionado.descricao}</p>:null}
          <p className="muted">Este compromisso é gerado automaticamente e não pode ser editado ou excluído pelo Calendário. Para alterar a previsão de entrega, edite a venda correspondente.</p>
          <div className="modal-footer"><button type="button" onClick={()=>setModal(null)}>Fechar</button></div>
        </div>:<form onSubmit={salvar}>
          <div className="form-grid">
            <label className="span2">Título *<input required value={form.titulo} onChange={e=>setForm({...form,titulo:e.target.value})}/></label>
            <label>Tipo<select value={form.tipo} onChange={e=>setForm({...form,tipo:e.target.value})}><option>MANUAL</option><option>ENTREGA</option><option>PAGAR</option><option>RECEBER</option><option>COMPRA_MATERIAL</option><option>ARTE</option><option>FOLLOW_UP</option></select></label>
            <label>Início *<input required type="datetime-local" value={form.data_inicio} onChange={e=>setForm({...form,data_inicio:e.target.value})}/></label>
            <label>Fim<input type="datetime-local" value={form.data_fim} onChange={e=>setForm({...form,data_fim:e.target.value})}/></label>
            <label>Cliente<select value={form.cliente_id} onChange={e=>setForm({...form,cliente_id:e.target.value})}><option value="">Sem cliente</option>{clientes.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
            <label className="span2">Processo<select value={form.processo_id} onChange={e=>setForm({...form,processo_id:e.target.value})}><option value="">Sem processo</option>{processos.map(p=><option key={p.id} value={p.id}>#{p.numero} {p.equipe_empresa?"— "+p.equipe_empresa:""}</option>)}</select></label>
          </div>
          <h3>Descrição</h3><textarea rows={4} value={form.descricao} onChange={e=>setForm({...form,descricao:e.target.value})}/>
          <div className="checks"><label><input type="checkbox" checked={form.concluido} onChange={e=>setForm({...form,concluido:e.target.checked})}/> Concluído</label></div>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            {modal==="editar"?<button className="danger-link" type="button" onClick={excluir} disabled={salvando}>Excluir</button>:null}
            <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>}
      </div>
    </div>}
  </main></AppShell>
}
