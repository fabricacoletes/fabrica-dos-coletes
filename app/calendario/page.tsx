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
  const [atrasados,setAtrasados]=useState<Evento[]>([]);
  const [sincronizando,setSincronizando]=useState(false);
  const [aviso,setAviso]=useState("");
  const [clientes,setClientes]=useState<Cliente[]>([]);
  const [processos,setProcessos]=useState<Processo[]>([]);
  const [referencia,setReferencia]=useState(()=>new Date());
  const [view,setView]=useState<ViewMode>("mes");
  const [modal,setModal]=useState<"novo"|"editar"|null>(null);
  const [selecionado,setSelecionado]=useState<Evento|null>(null);
  const [dayModal,setDayModal]=useState<{data:Date;eventos:Evento[]}|null>(null);
  const [form,setForm]=useState<any>({titulo:"",tipo:"MANUAL",data_inicio:"",data_fim:"",descricao:"",cliente_id:"",processo_id:"",concluido:false});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [maxEventos,setMaxEventos]=useState(99);

  const periodo=useMemo(()=>{
    const inicio=new Date(referencia.getFullYear(),referencia.getMonth(),1);
    const fim=new Date(referencia.getFullYear(),referencia.getMonth()+1,1);
    return {inicio,fim};
  },[referencia]);

  async function carregar(){
    const q=new URLSearchParams({inicio:periodo.inicio.toISOString(),fim:periodo.fim.toISOString()});
    const r=await fetch("/api/calendario?"+q.toString(),{cache:"no-store"});
    const d=await r.json();
    if(!r.ok){setErro(d.erro||"Não foi possível carregar o calendário.");return;}
    setEventos(d.eventos??[]);setClientes(d.clientes??[]);setProcessos(d.processos??[]);
    setAtrasados(d.atrasados??[]);
  }

  async function sincronizar(){
    setSincronizando(true);setAviso("");setErro("");
    try{
      const r=await fetch("/api/calendario/sincronizar",{method:"POST"});
      const d=await r.json();
      if(!r.ok)throw new Error(d.erro||"Não foi possível sincronizar.");
      setAviso(d.criados.length?"Eventos recuperados dos pedidos: "+d.criados.map((n:number)=>"#"+n).join(", ")+". Os prazos originais foram mantidos.":"Eventos dos pedidos conferidos. Nenhum evento ausente.");
      await carregar();
    }catch(e:any){setErro(e.message||"Não foi possível sincronizar.");}
    finally{setSincronizando(false);}
  }

  useEffect(()=>{carregar()},[periodo.inicio.getTime(),periodo.fim.getTime()]);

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

  function anterior(){const d=new Date(referencia);d.setMonth(d.getMonth()-1);setReferencia(d)}
  function proximo(){const d=new Date(referencia);d.setMonth(d.getMonth()+1);setReferencia(d)}

  const tituloPeriodo=referencia.toLocaleDateString("pt-BR",{month:"long",year:"numeric"});

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page calendar-page">
    <div className="page-head bs-page-head">
      <div><h1>Agenda da Fábrica</h1><p className="muted">Entregas, pagamentos, arte, compras e compromissos da equipe.</p></div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <button className="button-secondary" disabled={sincronizando} onClick={sincronizar}>{sincronizando?"Conferindo...":"Sincronizar pedidos"}</button>
        <button className="primary bs-primary" onClick={()=>novo()}>＋ Novo Compromisso</button>
      </div>
    </div>

    {aviso&&<p role="status">{aviso}</p>}
    {erro&&!modal&&<p role="alert" className="login-error">{erro}</p>}
    {atrasados.length>0&&<section className="calendar-overdue" style={{marginBottom:16,padding:16,background:"#fff",borderRadius:12,boxShadow:"0 2px 4px rgba(0,0,0,.09)"}} aria-label="Entregas pendentes de dias anteriores">
      <h2 style={{fontSize:18,marginTop:0}}>Entregas pendentes de dias anteriores ({atrasados.length})</h2>
      <p className="muted">Inclui meses anteriores. Abra o evento para ajustar o prazo ou marcar como concluído.</p>
      <div style={{display:"grid",gap:8}}>{atrasados.map(e=><button key={e.id} className="agenda-row" onClick={()=>editar(e)}>
        <div className="agenda-row-main"><strong>{e.titulo}</strong><span>{new Date(e.data_inicio).toLocaleDateString("pt-BR")} · Pendente</span></div><span>›</span>
      </button>)}</div>
    </section>}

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
        <div className="modal-head"><h2>{modal==="novo"?"Novo Compromisso":"Editar compromisso"}</h2><button onClick={()=>setModal(null)}>✕</button></div>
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

