"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";

type Evento = {
  id:string; titulo:string; tipo:string|null; data_inicio:string; data_fim:string|null;
  descricao:string|null; origem:string|null; concluido:boolean; cliente_id:string|null;
  processo_id:string|null; cliente_nome:string|null; processo_numero:number|null;
};
type Cliente = {id:string;nome:string};
type Processo = {id:string;numero:number;equipe_empresa:string|null};
type ViewMode = "semana"|"mes"|"lista";

function pad(n:number){return String(n).padStart(2,"0")}
function keyDate(d:Date){return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())}
function localInputValue(iso:string|null){
  if(!iso)return "";
  const d=new Date(iso);
  return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes());
}
function mondayOf(d:Date){
  const x=new Date(d);x.setHours(0,0,0,0);
  const day=x.getDay()||7;x.setDate(x.getDate()-day+1);return x;
}

export default function CalendarioPage(){
  const [eventos,setEventos]=useState<Evento[]>([]);
  const [clientes,setClientes]=useState<Cliente[]>([]);
  const [processos,setProcessos]=useState<Processo[]>([]);
  const [referencia,setReferencia]=useState(()=>new Date());
  const [view,setView]=useState<ViewMode>("semana");
  const [modal,setModal]=useState<"novo"|"editar"|null>(null);
  const [selecionado,setSelecionado]=useState<Evento|null>(null);
  const [form,setForm]=useState<any>({titulo:"",tipo:"MANUAL",data_inicio:"",data_fim:"",descricao:"",cliente_id:"",processo_id:"",concluido:false});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  const periodo=useMemo(()=>{
    if(view==="semana"){
      const inicio=mondayOf(referencia);
      const fim=new Date(inicio);fim.setDate(fim.getDate()+7);
      return {inicio,fim};
    }
    const inicio=new Date(referencia.getFullYear(),referencia.getMonth(),1);
    const fim=new Date(referencia.getFullYear(),referencia.getMonth()+1,1);
    return {inicio,fim};
  },[referencia,view]);

  async function carregar(){
    const q=new URLSearchParams({inicio:periodo.inicio.toISOString(),fim:periodo.fim.toISOString()});
    const r=await fetch("/api/calendario?"+q.toString(),{cache:"no-store"});
    const d=await r.json();
    setEventos(d.eventos??[]);setClientes(d.clientes??[]);setProcessos(d.processos??[]);
  }
  useEffect(()=>{carregar()},[periodo.inicio.getTime(),periodo.fim.getTime()]);

  const mapa=useMemo(()=>{
    const m:Record<string,Evento[]>={};
    for(const e of eventos){
      const k=keyDate(new Date(e.data_inicio));
      (m[k]??=[]).push(e);
    }
    return m;
  },[eventos]);

  const weekDays=useMemo(()=>{
    const first=mondayOf(referencia);
    return Array.from({length:7},(_,i)=>{const d=new Date(first);d.setDate(first.getDate()+i);return d});
  },[referencia]);

  const monthDays=useMemo(()=>{
    const first=new Date(referencia.getFullYear(),referencia.getMonth(),1);
    const firstDay=first.getDay();
    const total=new Date(referencia.getFullYear(),referencia.getMonth()+1,0).getDate();
    const arr:(number|null)[]=[];
    for(let i=0;i<firstDay;i++)arr.push(null);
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
    setSelecionado(e);setErro("");
    setForm({titulo:e.titulo,tipo:e.tipo??"MANUAL",data_inicio:localInputValue(e.data_inicio),data_fim:localInputValue(e.data_fim),descricao:e.descricao??"",cliente_id:e.cliente_id??"",processo_id:e.processo_id??"",concluido:e.concluido});
    setModal("editar");
  }

  async function salvar(ev:FormEvent){
    ev.preventDefault();setSalvando(true);setErro("");
    const url=modal==="editar"&&selecionado?"/api/calendario/"+selecionado.id:"/api/calendario";
    const payload={...form,data_inicio:new Date(form.data_inicio).toISOString(),data_fim:form.data_fim?new Date(form.data_fim).toISOString():null};
    const r=await fetch(url,{method:modal==="editar"?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível salvar.");setSalvando(false);return}
    setModal(null);setSalvando(false);await carregar();
  }

  async function excluir(){
    if(!selecionado||!confirm("Excluir este compromisso?"))return;
    await fetch("/api/calendario/"+selecionado.id,{method:"DELETE"});
    setModal(null);await carregar();
  }

  function anterior(){
    const d=new Date(referencia);
    if(view==="semana")d.setDate(d.getDate()-7);else d.setMonth(d.getMonth()-1);
    setReferencia(d);
  }
  function proximo(){
    const d=new Date(referencia);
    if(view==="semana")d.setDate(d.getDate()+7);else d.setMonth(d.getMonth()+1);
    setReferencia(d);
  }

  const tituloPeriodo=view==="semana"
    ? weekDays[0].toLocaleDateString("pt-BR",{day:"2-digit",month:"short"})+" — "+weekDays[6].toLocaleDateString("pt-BR",{day:"2-digit",month:"short",year:"numeric"})
    : referencia.toLocaleDateString("pt-BR",{month:"long",year:"numeric"});

  return <AppShell title="Calendário"><main className="content standalone bs-page calendar-page">
    <div className="page-head bs-page-head">
      <div><div className="page-kicker">AGENDA</div><h1>Calendário</h1><p className="muted">Entregas, pagamentos, arte, compras e compromissos da equipe.</p></div>
      <button className="primary bs-primary" onClick={()=>novo()}>＋ Novo compromisso</button>
    </div>

    <div className="calendar-panel">
      <div className="calendar-topline">
        <div className="calendar-nav">
          <button className="icon-button" onClick={anterior}>‹</button>
          <button className="button-secondary" onClick={()=>setReferencia(new Date())}>Hoje</button>
          <button className="icon-button" onClick={proximo}>›</button>
          <strong className="calendar-period">{tituloPeriodo}</strong>
        </div>
        <div className="segmented">
          <button className={view==="semana"?"active":""} onClick={()=>setView("semana")}>Semana</button>
          <button className={view==="mes"?"active":""} onClick={()=>setView("mes")}>Mês</button>
          <button className={view==="lista"?"active":""} onClick={()=>setView("lista")}>Lista</button>
        </div>
      </div>

      {view==="semana"&&<div className="week-calendar">
        <div className="week-head-spacer"/>
        {weekDays.map(d=><div key={d.toISOString()} className={"week-day-head "+(keyDate(d)===keyDate(new Date())?"today":"")}>
          <span>{d.toLocaleDateString("pt-BR",{weekday:"short"}).replace(".","")}</span>
          <strong>{d.getDate()}</strong>
        </div>)}
        <div className="week-time-col">
          {[8,9,10,11,12,13,14,15,16,17,18,19,20].map(h=><div key={h}>{pad(h)}:00</div>)}
        </div>
        {weekDays.map(d=><div key={keyDate(d)} className="week-day-col" onDoubleClick={()=>novo(d)}>
          {Array.from({length:13},(_,i)=><div key={i} className="week-hour-line"/>)}
          {(mapa[keyDate(d)]??[]).map(e=>{
            const dt=new Date(e.data_inicio);
            const hour=dt.getHours()+dt.getMinutes()/60;
            const top=Math.max(0,(hour-8)*56);
            return <button key={e.id} className={"week-event "+(e.concluido?"done":"")} style={{top}} onClick={()=>editar(e)}>
              <strong>{new Date(e.data_inicio).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}</strong>
              <span>{e.titulo}</span>
              {e.cliente_nome?<small>{e.cliente_nome}</small>:null}
            </button>
          })}
        </div>)}
      </div>}

      {view==="mes"&&<>
        <div className="calendar-grid calendar-head">
          {["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(x=><div key={x}>{x}</div>)}
        </div>
        <div className="calendar-grid month-grid">
          {monthDays.map((dia,idx)=>{
            if(!dia)return <div key={idx} className="calendar-cell empty-cell"/>;
            const d=new Date(referencia.getFullYear(),referencia.getMonth(),dia);
            const lista=mapa[keyDate(d)]??[];
            return <div key={idx} className={"calendar-cell "+(keyDate(d)===keyDate(new Date())?"today":"")} onDoubleClick={()=>novo(d)}>
              <div className="calendar-day">{dia}</div>
              <div className="calendar-events">
                {lista.slice(0,4).map(e=><button key={e.id} className={e.concluido?"calendar-event done":"calendar-event"} onClick={()=>editar(e)}>
                  <span>{new Date(e.data_inicio).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}</span> {e.titulo}
                </button>)}
                {lista.length>4?<div className="more-events">+{lista.length-4} eventos</div>:null}
              </div>
            </div>
          })}
        </div>
      </>}

      {view==="lista"&&<div className="agenda-list">
        {eventos.map(e=><button key={e.id} className="agenda-row" onClick={()=>editar(e)}>
          <div className="agenda-date"><strong>{new Date(e.data_inicio).getDate()}</strong><span>{new Date(e.data_inicio).toLocaleDateString("pt-BR",{month:"short"})}</span></div>
          <div><strong>{e.titulo}</strong><span>{new Date(e.data_inicio).toLocaleString("pt-BR")} · {e.cliente_nome||e.tipo||"Compromisso"}</span></div>
          <span className={e.concluido?"badge ok":"badge off"}>{e.concluido?"Concluído":"Aberto"}</span>
        </button>)}
        {!eventos.length?<div className="empty">Nenhum evento neste período.</div>:null}
      </div>}
    </div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><div><div className="page-kicker">CALENDÁRIO</div><h2>{modal==="novo"?"Novo compromisso":"Editar compromisso"}</h2></div><button onClick={()=>setModal(null)}>✕</button></div>
        <form onSubmit={salvar}>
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
            {modal==="editar"?<button className="danger-link" type="button" onClick={excluir}>Excluir</button>:null}
            <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}
