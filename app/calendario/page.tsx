"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type Evento = {
  id:string; titulo:string; tipo:string|null; data_inicio:string; data_fim:string|null;
  descricao:string|null; origem:string|null; concluido:boolean; cliente_id:string|null;
  processo_id:string|null; cliente_nome:string|null; processo_numero:number|null;
};
type Cliente = {id:string;nome:string};
type Processo = {id:string;numero:number;equipe_empresa:string|null};

function pad(n:number){return String(n).padStart(2,"0")}
function localInputValue(iso:string|null){
  if(!iso)return "";
  const d=new Date(iso);
  const y=d.getFullYear(),m=pad(d.getMonth()+1),day=pad(d.getDate()),h=pad(d.getHours()),min=pad(d.getMinutes());
  return y+"-"+m+"-"+day+"T"+h+":"+min;
}

export default function CalendarioPage(){
  const [eventos,setEventos]=useState<Evento[]>([]);
  const [clientes,setClientes]=useState<Cliente[]>([]);
  const [processos,setProcessos]=useState<Processo[]>([]);
  const [mes,setMes]=useState(()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth(),1)});
  const [modal,setModal]=useState<"novo"|"editar"|null>(null);
  const [selecionado,setSelecionado]=useState<Evento|null>(null);
  const [form,setForm]=useState<any>({titulo:"",tipo:"MANUAL",data_inicio:"",data_fim:"",descricao:"",cliente_id:"",processo_id:"",concluido:false});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  const inicio=new Date(mes.getFullYear(),mes.getMonth(),1);
  const fim=new Date(mes.getFullYear(),mes.getMonth()+1,1);

  async function carregar(){
    const q=new URLSearchParams({inicio:inicio.toISOString(),fim:fim.toISOString()});
    const r=await fetch("/api/calendario?"+q.toString(),{cache:"no-store"});
    const d=await r.json();
    setEventos(d.eventos??[]);setClientes(d.clientes??[]);setProcessos(d.processos??[]);
  }
  useEffect(()=>{carregar()},[mes.getFullYear(),mes.getMonth()]);

  const mapa=useMemo(()=>{
    const m:Record<string,Evento[]>={};
    for(const e of eventos){
      const d=new Date(e.data_inicio);
      const k=d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
      (m[k]??=[]).push(e);
    }
    return m;
  },[eventos]);

  const dias=useMemo(()=>{
    const firstDay=new Date(mes.getFullYear(),mes.getMonth(),1).getDay();
    const total=new Date(mes.getFullYear(),mes.getMonth()+1,0).getDate();
    const arr:(number|null)[]=[];
    for(let i=0;i<firstDay;i++)arr.push(null);
    for(let d=1;d<=total;d++)arr.push(d);
    while(arr.length%7)arr.push(null);
    return arr;
  },[mes]);

  function novo(data?:number){
    const d=data?new Date(mes.getFullYear(),mes.getMonth(),data,9,0):new Date();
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

  const tituloMes=mes.toLocaleDateString("pt-BR",{month:"long",year:"numeric"});

  return <main className="content standalone">
    <div className="page-head">
      <div><h1>Calendário</h1><p className="muted">Compromissos, entregas e eventos operacionais.</p></div>
      <button className="primary" onClick={()=>novo()}>+ Novo compromisso</button>
    </div>

    <div className="calendar-toolbar">
      <button onClick={()=>setMes(new Date(mes.getFullYear(),mes.getMonth()-1,1))}>←</button>
      <h2 style={{textTransform:"capitalize"}}>{tituloMes}</h2>
      <button onClick={()=>setMes(new Date(mes.getFullYear(),mes.getMonth()+1,1))}>→</button>
      <button onClick={()=>{const d=new Date();setMes(new Date(d.getFullYear(),d.getMonth(),1))}}>Hoje</button>
    </div>

    <div className="calendar-grid calendar-head">
      {["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(x=><div key={x}>{x}</div>)}
    </div>
    <div className="calendar-grid">
      {dias.map((dia,idx)=>{
        if(!dia)return <div key={idx} className="calendar-cell empty-cell"/>;
        const k=mes.getFullYear()+"-"+pad(mes.getMonth()+1)+"-"+pad(dia);
        const lista=mapa[k]??[];
        return <div key={idx} className="calendar-cell" onDoubleClick={()=>novo(dia)}>
          <div className="calendar-day">{dia}</div>
          <div className="calendar-events">
            {lista.slice(0,4).map(e=><button key={e.id} className={e.concluido?"calendar-event done":"calendar-event"} onClick={()=>editar(e)}>
              <span>{new Date(e.data_inicio).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}</span> {e.titulo}
            </button>)}
            {lista.length>4?<div className="muted">+{lista.length-4} evento(s)</div>:null}
          </div>
        </div>
      })}
    </div>

    <h2 style={{marginTop:30}}>Eventos do mês</h2>
    <div className="table-wrap"><table className="data-table"><thead><tr>
      <th>Data</th><th>Título</th><th>Tipo</th><th>Cliente</th><th>Processo</th><th>Origem</th><th>Status</th><th>Ações</th>
    </tr></thead><tbody>
      {eventos.map(e=><tr key={e.id}>
        <td>{new Date(e.data_inicio).toLocaleString("pt-BR")}</td><td>{e.titulo}</td><td>{e.tipo||"-"}</td><td>{e.cliente_nome||"-"}</td>
        <td>{e.processo_numero?"#"+e.processo_numero:"-"}</td><td>{e.origem||"-"}</td>
        <td><span className={e.concluido?"badge ok":"badge off"}>{e.concluido?"Concluído":"Aberto"}</span></td>
        <td><button onClick={()=>editar(e)}>Editar</button></td>
      </tr>)}
      {!eventos.length&&<tr><td colSpan={8} className="empty">Nenhum evento neste mês.</td></tr>}
    </tbody></table></div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="novo"?"Novo compromisso":"Editar compromisso"}</h2><button onClick={()=>setModal(null)}>✕</button></div>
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
  </main>
}
