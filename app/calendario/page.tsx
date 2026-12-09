"use client";
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";
import {useEntregaComSaldo} from "@/components/EntregaComSaldo";

import { CSSProperties, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import styles from "./calendar-tv.module.css";
import AppShell from "@/components/ui/AppShell";
import {ETAPAS_PEDIDO,normalizarStatusPedido,pedidoEmConcluidos,etapaPorStatus} from "@/lib/order-stage-names";
import {hojeCalendario,referenciaHojeCalendario} from "@/lib/calendar-today";
import { feriados } from "@/lib/prazo";
import { diasGradeMensal } from "@/lib/calendar-month";

type Evento = {
  id:string; titulo:string; tipo:string|null; data_inicio:string; data_fim:string|null;
  descricao:string|null; origem:string|null; concluido:boolean; cliente_id:string|null;
  processo_id:string|null; cliente_nome:string|null; processo_numero:number|null;
  equipe_empresa:string|null; quantidade_pecas:string|number; processo_status:string|null; processo_fase:string|null;
};
type Cliente = {id:string;nome:string;equipe_empresa?:string|null;whatsapp?:string|null;telefone?:string|null};
type Processo = {id:string;numero:number;equipe_empresa:string|null;fase:string;status:string|null;cliente_id:string|null;forma_pagamento:string|null;valor_total:string|number;valor_pago:string|number;reposicao:boolean;prazo_dias_uteis:number|null;valor_entrada_acordado:string|number|null};
type ViewMode = "mes"|"lista";

function tituloCalendario(evento:Evento){
  const entrega=Boolean(evento.processo_id)&&(
    ["DIGITACAO_PEDIDO","ENTREGA_LAYOUT_ETIQUETA","ENTREGA_AUTOMATICA","ENTREGA_AJUSTADA"].includes(evento.origem||"")||
    /^(?:ENTREGA DE LAYOUT|ENTREGA DE MATERIAL|DIGITAÇÃO|LAYOUT|ENTREGA)\b/i.test(evento.titulo.trim())
  );
  if(!entrega)return evento.titulo;
  const base=evento.titulo.replace(/^(?:ENTREGA DE LAYOUT|ENTREGA DE MATERIAL|DIGITAÇÃO|LAYOUT|ENTREGA)\s*[-–—:]?\s*/i,"")
    .replace(/^\d+(?:[.,]\d+)?\s*[-–—:]\s*/,"").replace(/\s*#\d+\s*$/,"").trim();
  const nome=evento.equipe_empresa?.trim()||evento.cliente_nome?.trim()||base||"Cliente";
  const quantidade=Number(evento.quantidade_pecas||0).toLocaleString("pt-BR");
  return quantidade+" - "+nome+(evento.processo_numero?" #"+evento.processo_numero:"");
}
function pad(n:number){return String(n).padStart(2,"0")}
function keyDate(d:Date){return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())}
function localInputValue(iso:string|null){
  if(!iso)return "";
  const d=new Date(iso);
  return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes());
}
function eventColor(evento:Evento){
  const coresOutros:Record<string,string>={PAGAR:"#dc3545",RECEBER:"#00BCD4",COMPRA_MATERIAL:"#FF00FF",ARTE:etapaPorStatus("PRENSA")!.cor};
  const eventoDeEtapa=["DIGITACAO_PEDIDO","ENTREGA_LAYOUT_ETIQUETA","ENTREGA_AUTOMATICA","ENTREGA_AJUSTADA"].includes(evento.origem||"");
  if(!eventoDeEtapa&&coresOutros[evento.tipo||""])return coresOutros[evento.tipo||""];
  if(evento.processo_fase==="VENDA"){
    const status=normalizarStatusPedido(evento.processo_status);
    if(["DIGITACAO","LAYOUT_APROVACAO","PRENSA"].includes(status))return etapaPorStatus(status)!.cor;
  }
  if(evento.origem==="ENTREGA_LAYOUT_ETIQUETA"||/^(?:ENTREGA DE )?LAYOUT\b/i.test(evento.titulo.trim()))return etapaPorStatus("LAYOUT_APROVACAO")!.cor;
  switch(evento.tipo){
    case "ENTREGA": return etapaPorStatus("PRENSA")!.cor;
    case "PAGAR": return "#dc3545";
    case "RECEBER": return "#00BCD4";
    case "COMPRA_MATERIAL": return "#FF00FF";
    case "ARTE": return etapaPorStatus("PRENSA")!.cor;
    case "FOLLOW_UP": return "#fd7e14";
    default: return "#0f7fb1";
  }
}

export default function CalendarioPage(){
  const entregaComSaldo=useEntregaComSaldo();
  const [eventos,setEventos]=useState<Evento[]>([]);
  const [sincronizando,setSincronizando]=useState(false);
  const [aviso,setAviso]=useState("");
  const [clientes,setClientes]=useState<Cliente[]>([]);
  const [clienteBusca,setClienteBusca]=useState("");
  const [processos,setProcessos]=useState<Processo[]>([]);
  const [referencia,setReferencia]=useState(()=>referenciaHojeCalendario());
  const [hoje,setHoje]=useState(()=>hojeCalendario());
  const [view,setView]=useState<ViewMode>("mes");
  const [modal,setModal]=useState<"novo"|"editar"|null>(null);
  const [selecionado,setSelecionado]=useState<Evento|null>(null);
  const [dayModal,setDayModal]=useState<{data:Date;eventos:Evento[]}|null>(null);
  const [form,setForm]=useState<any>({titulo:"",tipo:"ENTREGA",data_inicio:"",data_fim:"",descricao:"",cliente_id:"",processo_id:"",concluido:false});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [modoTv,setModoTv]=useState(false);
  const [tvAlturaEvento,setTvAlturaEvento]=useState(24);
  const gradeTv=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    try{if(localStorage.getItem("fdc-calendario-tv")==="1")setModoTv(true);}catch{}
  },[]);
  useEffect(()=>{
    if(!modoTv)return;
    const anterior=document.body.style.overflow;
    document.body.style.overflow="hidden";
    return ()=>{document.body.style.overflow=anterior;};
  },[modoTv]);
  function alternarTv(){
    const ativo=!modoTv;
    setModoTv(ativo);setView("mes");
    try{localStorage.setItem("fdc-calendario-tv",ativo?"1":"0");}catch{}
  }

  const periodo=useMemo(()=>{
    const dias=diasGradeMensal(referencia);
    const inicio=dias[0];
    const fim=new Date(dias[dias.length-1]);fim.setDate(fim.getDate()+1);
    return {inicio,fim};
  },[referencia]);

  async function carregar(){
    const q=new URLSearchParams({inicio:periodo.inicio.toISOString(),fim:periodo.fim.toISOString()});
    const r=await fetch("/api/calendario?"+q.toString(),{cache:"no-store"});
    const d=await r.json();
    if(!r.ok){setErro(d.erro||"Não foi possível carregar o calendário.");return;}
    setEventos(d.eventos??[]);setClientes(d.clientes??[]);setProcessos(d.processos??[]);
  }

  async function sincronizar(){
    setSincronizando(true);setAviso("");setErro("");
    try{
      const r=await fetch("/api/calendario/sincronizar",{method:"POST"});
      const d=await r.json();
      if(!r.ok)throw new Error(d.erro||"Não foi possível sincronizar.");
      setAviso([
        d.criados.length?"Eventos recuperados dos pedidos: "+d.criados.map((n:number)=>"#"+n).join(", ")+". Os prazos originais foram mantidos.":"",
        d.consolidados?.length?"Eventos extras desativados dos pedidos: "+d.consolidados.map((n:number)=>"#"+n).join(", ")+". A entrega prevista e o histórico foram preservados.":""
      ].filter(Boolean).join(" ")||"Eventos dos pedidos conferidos. Nenhum evento ausente ou extra.");
      await carregar();
    }catch(e:any){setErro(e.message||"Não foi possível sincronizar.");}
    finally{setSincronizando(false);}
  }

  useEffect(()=>{
    const atualizarHoje=()=>setHoje(hojeCalendario());
    atualizarHoje();
    const timer=window.setInterval(atualizarHoje,30000);
    window.addEventListener("focus",atualizarHoje);
    window.addEventListener("pageshow",atualizarHoje);
    document.addEventListener("visibilitychange",atualizarHoje);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",atualizarHoje);window.removeEventListener("pageshow",atualizarHoje);document.removeEventListener("visibilitychange",atualizarHoje);};
  },[]);

  // O painel da equipe recarrega e retorna ao mês atual a cada cinco minutos.
  useEffect(()=>{
    if(modal)return;
    const timer=window.setInterval(()=>window.location.reload(),5*60*1000);
    return ()=>window.clearInterval(timer);
  },[modal]);

  useEffect(()=>{carregar()},[periodo.inicio.getTime(),periodo.fim.getTime()]);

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
    const keys=Object.keys(mapa).filter(k=>new Date(k+"T12:00:00").getMonth()===referencia.getMonth()).sort();
    return keys.map(k=>({data:new Date(k+"T12:00:00"),eventos:mapa[k]}));
  },[mapa,referencia]);

  const monthDays=useMemo(()=>{
    return diasGradeMensal(referencia);
  },[referencia]);

  const feriadosVisiveis=useMemo(()=>{
    const anos=[...new Set(monthDays.map(d=>d.getFullYear()))];
    return new Set(anos.flatMap(ano=>[...feriados(ano)]));
  },[monthDays]);

  const cargasSemanais=useMemo(()=>Array.from({length:monthDays.length/7},(_,semana)=>
    Math.max(0,...monthDays.slice(semana*7,semana*7+7).map(d=>(mapa[keyDate(d)]??[]).length))
  ),[monthDays,mapa]);
  const cargaTotal=cargasSemanais.reduce((total,carga)=>total+carga,0);

  useEffect(()=>{
    if(!modoTv||!gradeTv.current)return;
    const grade=gradeTv.current;
    const ajustar=()=>setTvAlturaEvento(Math.max(1,Math.min(24,Math.floor((grade.clientHeight-cargasSemanais.length*36)/Math.max(1,cargaTotal))-2)));
    ajustar();
    const observer=new ResizeObserver(ajustar);
    observer.observe(grade);
    return ()=>observer.disconnect();
  },[modoTv,cargasSemanais.length,cargaTotal]);

  function novo(data?:Date){
    const d=data?new Date(data):new Date();
    if(data)d.setHours(9,0,0,0);
    setSelecionado(null);setErro("");
    setClienteBusca("");
    setForm({titulo:"",tipo:"ENTREGA",status:"",status_anterior:"",data_inicio:localInputValue(d.toISOString()),data_fim:"",descricao:"",cliente_id:"",processo_id:"",concluido:false});
    setModal("novo");
  }

  function editar(e:Evento){
    setDayModal(null);
    setSelecionado(e);setErro("");
    const pedido=processos.find(p=>p.id===e.processo_id);
    const status=pedido?.fase==="VENDA"?normalizarStatusPedido(e.processo_status||pedido.status):"";
    const cliente=clientes.find(c=>c.id===e.cliente_id);
    setClienteBusca(cliente?rotuloCliente(cliente):e.cliente_nome||"");
    setForm({titulo:tituloCalendario(e),tipo:e.origem==="ENTREGA_LAYOUT_ETIQUETA"?"ARTE":["ENTREGA","PAGAR","RECEBER","COMPRA_MATERIAL","ARTE"].includes(e.tipo||"")?e.tipo:"ENTREGA",status,status_anterior:status,data_inicio:localInputValue(e.data_inicio),data_fim:localInputValue(e.data_fim),descricao:e.descricao??"",cliente_id:e.cliente_id??"",processo_id:e.processo_id??"",concluido:e.concluido});
    setModal("editar");
  }

  const pedidoSelecionado=processos.find(p=>p.id===form.processo_id);
  function rotuloCliente(c:Cliente){
    return [c.nome,c.equipe_empresa,c.whatsapp||c.telefone].filter(Boolean).join(" · ");
  }
  function buscarCliente(texto:string){
    setClienteBusca(texto);
    const cliente=clientes.find(c=>rotuloCliente(c)===texto);
    setForm((atual:any)=>({...atual,cliente_id:cliente?.id||""}));
  }
  function selecionarProcesso(id:string){
    const p=processos.find(p=>p.id===id);
    const status=p?.fase==="VENDA"?normalizarStatusPedido(p.status):"";
    const cliente=clientes.find(c=>c.id===p?.cliente_id);
    if(cliente)setClienteBusca(rotuloCliente(cliente));
    setForm((atual:any)=>({...atual,processo_id:id,status,status_anterior:status,cliente_id:p?.cliente_id||atual.cliente_id}));
  }
  const linkPedido=pedidoSelecionado?(pedidoSelecionado.fase==="ORCAMENTO"?"/orcamentos":pedidoEmConcluidos(pedidoSelecionado.status)?"/concluidos":"/vendas")+"?processo="+encodeURIComponent(pedidoSelecionado.id):"";

  async function salvar(ev:FormEvent){
    ev.preventDefault();setErro("");
    if(clienteBusca.trim()&&!form.cliente_id){setErro("Escolha o cliente nos resultados da busca.");return;}
    const autorizacao=form.status==="ENTREGUE"&&form.status_anterior!=="ENTREGUE"&&pedidoSelecionado?await entregaComSaldo.solicitar(pedidoSelecionado.numero,Number(pedidoSelecionado.valor_total),Number(pedidoSelecionado.valor_pago)):{};
    if(autorizacao===null)return;
    setSalvando(true);
    const url=modal==="editar"&&selecionado?"/api/calendario/"+selecionado.id:"/api/calendario";
    const payload={...form,...autorizacao,corrigir_producao:normalizarStatusPedido(form.status_anterior)==="PRENSA"&&["DIGITACAO","LAYOUT_APROVACAO"].includes(form.status),titulo:modal==="editar"&&selecionado&&form.titulo===tituloCalendario(selecionado)?selecionado.titulo:form.titulo,data_inicio:new Date(form.data_inicio).toISOString(),data_fim:form.data_fim?new Date(form.data_fim).toISOString():null};
    try{
      const r=await fetch(url,{method:modal==="editar"?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){setErro(d.erro??"Não foi possível salvar.");return;}
      setModal(null);await carregar();
    }catch{setErro("Não foi possível confirmar a atualização. Reabra o calendário para conferir antes de tentar novamente.");}
    finally{setSalvando(false);}
  }

  async function excluir(){
    if(!selecionado||!await confirmarExclusao("Excluir este compromisso?"))return;
    await fetch("/api/calendario/"+selecionado.id,{method:"DELETE"});
    setModal(null);await carregar();
  }

  function anterior(){setReferencia(new Date(referencia.getFullYear(),referencia.getMonth()-1,1))}
  function proximo(){setReferencia(new Date(referencia.getFullYear(),referencia.getMonth()+1,1))}

  const tituloPeriodo=referencia.toLocaleDateString("pt-BR",{month:"long",year:"numeric"});

  return <AppShell title="Painel de Controle"><main className={"content standalone bs-page calendar-page "+(modoTv?styles.tv:styles.normal)} style={modoTv?{"--tv-event-height":tvAlturaEvento+"px"} as CSSProperties:undefined}>
    <div className="page-head bs-page-head">
      <div><h1>Agenda da Fábrica</h1><p className="muted">Entregas, pagamentos, arte, compras e compromissos da equipe.</p></div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <button className="button-secondary" aria-pressed={modoTv} onClick={alternarTv} data-ui-action="neutral">Modo TV</button>
        <button className="button-secondary" disabled={sincronizando} onClick={sincronizar} title={"Sincronizar pedidos"} data-ui-action="neutral">{sincronizando?"Conferindo...":"Sincronizar"}</button>
        <button className="primary bs-primary" onClick={()=>novo()} data-ui-action="add">＋ Novo Compromisso</button>
      </div>
    </div>

    {aviso&&<p role="status">{aviso}</p>}
    {erro&&!modal&&<p role="alert" className="login-error">{erro}</p>}

    <div className="calendar-panel">
      <div className="calendar-topline">
        <div className="calendar-nav">
          <button className="icon-button" onClick={anterior} aria-label="Anterior" data-ui-icon="true" data-ui-action="neutral">‹</button>
          <button className="button-secondary" onClick={()=>{setHoje(hojeCalendario());setReferencia(referenciaHojeCalendario());}} data-ui-action="neutral">Hoje</button>
          <button className="icon-button" onClick={proximo} aria-label="Próximo" data-ui-icon="true" data-ui-action="neutral">›</button>
          <strong className="calendar-period">{tituloPeriodo}</strong>
        </div>
        {modoTv?<button className="button-secondary" onClick={alternarTv} title={"Sair do Modo TV"} data-ui-action="neutral">Sair do TV</button>:<div className="segmented">
          <button className={view==="mes"?"active":""} onClick={()=>setView("mes")} data-ui-action="neutral">Mês</button>
          <button className={view==="lista"?"active":""} onClick={()=>setView("lista")} data-ui-action="neutral">Lista</button>
        </div>}
      </div>

      {view==="mes"&&<>
        <div className="calendar-grid calendar-head">
          {["SEG.","TER.","QUA.","QUI.","SEX.","SÁB.","DOM."].map(x=><div key={x}>{x}</div>)}
        </div>
        <div ref={gradeTv} className="calendar-grid month-grid" style={modoTv?{gridTemplateRows:cargasSemanais.map(carga=>`minmax(0, ${36+carga*(tvAlturaEvento+2)}fr)`).join(" ")}:undefined}>
          {monthDays.map((d,idx)=>{
            const dia=d.getDate();
            const outroMes=d.getMonth()!==referencia.getMonth();
            const feriado=feriadosVisiveis.has(keyDate(d));
            const naoUtil=d.getDay()===0||d.getDay()===6||feriado;
            const lista=mapa[keyDate(d)]??[];
            const visiveis=lista;
            return <div key={idx} aria-current={keyDate(d)===hoje?"date":undefined} className={"calendar-cell "+(keyDate(d)===hoje?"today "+styles.hoje+" ":"")+(naoUtil?styles.naoUtil:"")} style={outroMes&&!naoUtil?{backgroundColor:"#f3f5f7"}:undefined}>
              <button className="calendar-day" onClick={()=>novo(d)} title={d.toLocaleDateString("pt-BR")+(feriado?" — Feriado":"")+" — Novo compromisso"}>{outroMes?dia+"/"+pad(d.getMonth()+1):dia}</button>
              <div className="calendar-events">
                {visiveis.map(e=><button
                  key={e.id}
                  className={e.concluido?"calendar-event done":"calendar-event"}
                  style={{backgroundColor:eventColor(e),color:eventColor(e)==="#ffc107"?"#212529":"#fff"}}
                  onClick={()=>editar(e)}
                  title={tituloCalendario(e)}
                >{tituloCalendario(e)}</button>)}
                {lista.length>visiveis.length?<button className="more-events" onClick={()=>setDayModal({data:d,eventos:lista})} data-ui-action="neutral">+{lista.length-visiveis.length} Eventos</button>:null}
              </div>
            </div>
          })}
        </div>
      </>}

      {view==="lista"&&<div className="agenda-list">
        {gruposLista.map(g=><div className="agenda-day-group" key={keyDate(g.data)}>
          <div className="agenda-day-title">{g.data.toLocaleDateString("pt-BR",{weekday:"long",day:"2-digit",month:"long"})}</div>
          {g.eventos.map(e=><button key={e.id} className="agenda-row" style={{borderLeft:"4px solid "+eventColor(e)}} onClick={()=>editar(e)}>
            <div className="agenda-row-main">
              <strong>{tituloCalendario(e)}</strong>
              <span>
                {new Date(e.data_inicio).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}
                {" · "}{e.cliente_nome||e.tipo||"Compromisso"}
                {e.processo_numero?" · Pedido #"+e.processo_numero:""}
              </span>
            </div>
            <span className={e.concluido?"badge ok":"badge off"}>{e.concluido?"Concluído":"Aberto"}</span>
          </button>)}
        </div>)}
        {!gruposLista.length?<div className="empty">Nenhum evento neste período.</div>:null}
      </div>}
    </div>

    {dayModal&&<div className="modal-backdrop" onMouseDown={()=>setDayModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <h2>Eventos de {dayModal.data.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long"})}</h2>
          <button onClick={()=>setDayModal(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
        </div>
        <div style={{display:"grid",gap:10}}>
          {dayModal.eventos.map(e=><button key={e.id} className="agenda-row" onClick={()=>editar(e)}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <span style={{width:12,height:12,borderRadius:"50%",background:eventColor(e),flex:"0 0 auto"}}/>
              <div className="agenda-row-main">
                <strong>{tituloCalendario(e)}</strong>
                <span>{new Date(e.data_inicio).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})} · {e.cliente_nome||e.tipo||"Compromisso"}</span>
              </div>
            </div>
            <span>›</span>
          </button>)}
        </div>
      </div>
    </div>}

    {modal&&<div className="modal-backdrop" onMouseDown={()=>{if(!salvando)setModal(null);}}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="novo"?"Novo Compromisso":"Editar compromisso"}</h2><button disabled={salvando} onClick={()=>setModal(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button></div>
        <form onSubmit={salvar}>
          <div className="form-grid">
            <label className="span2">Título *<input required value={form.titulo} onChange={e=>setForm({...form,titulo:e.target.value})}/></label>
            <label>Tipo<select value={form.tipo} onChange={e=>setForm({...form,tipo:e.target.value})}><option value="ENTREGA">ENTREGA</option><option value="PAGAR">A PAGAR</option><option value="RECEBER">A RECEBER</option><option value="COMPRA_MATERIAL">COMPRAR MATERIAL</option><option value="ARTE">ENTREGAR LAYOUT</option></select></label>
            <label>Início *<input required type="datetime-local" value={form.data_inicio} onChange={e=>setForm({...form,data_inicio:e.target.value})}/></label>
            <label>Fim<input type="datetime-local" value={form.data_fim} onChange={e=>setForm({...form,data_fim:e.target.value})}/></label>
            <label>Cliente<input type="search" list="clientes-calendario" placeholder="Digite o nome, equipe ou telefone..." value={clienteBusca} onChange={e=>buscarCliente(e.target.value)} autoComplete="off"/>
              <datalist id="clientes-calendario">{clientes.map(c=><option key={c.id} value={rotuloCliente(c)}/>)}</datalist>
            </label>
            <label className="span2">Processo<select value={form.processo_id} onChange={e=>selecionarProcesso(e.target.value)}><option value="">Sem processo</option>{processos.map(p=><option key={p.id} value={p.id}>#{p.numero} {p.equipe_empresa?"— "+p.equipe_empresa:""}</option>)}</select></label>
            <label>Status<select value={form.status||""} disabled={pedidoSelecionado?.fase!=="VENDA"} onChange={e=>setForm({...form,status:e.target.value,tipo:e.target.value==="LAYOUT_APROVACAO"?"ARTE":["PRENSA","MATERIAL_EM_LOJA","ENTREGUE","CANCELADA"].includes(e.target.value)?"ENTREGA":form.tipo})}>
              {!form.status?<option value="">Selecione um pedido de venda</option>:null}
              {ETAPAS_PEDIDO.map(etapa=><option key={etapa.status} value={etapa.status}>{etapa.status==="LAYOUT_APROVACAO"?"LAYOUT EM DESENVOL.":etapa.etiqueta}</option>)}
            </select></label>
          </div>
          {normalizarStatusPedido(form.status_anterior)==="PRENSA"&&form.status==="DIGITACAO"?<p className="muted">Ao salvar, a produção registrada será desfeita e o pedido voltará para DIGITAÇÃO. Os produtos e pagamentos serão preservados. A previsão de entrega existente será mantida.</p>:null}
          <h3>Descrição</h3><textarea rows={4} value={form.descricao} onChange={e=>setForm({...form,descricao:e.target.value})}/>

          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer calendar-modal-actions">
            {modal==="editar"?<button className="danger-link" type="button" disabled={salvando} onClick={excluir} data-ui-action="delete">Excluir</button>:null}
            {linkPedido?<a className="button-secondary" href={linkPedido} target="_blank" rel="noopener noreferrer" data-ui-action="neutral">Abrir pedido</a>:<button type="button" disabled data-ui-action="neutral">Abrir pedido</button>}
            <button type="button" disabled={salvando} onClick={()=>setModal(null)} data-ui-action="neutral">Cancelar</button>
            <button className="primary" type="submit" disabled={salvando} data-ui-action="neutral">{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>
      </div>
    </div>}
    <style jsx>{`
      .calendar-modal-actions {
        display:flex;
        align-items:center;
        justify-content:flex-end;
        gap:8px;
      }
      .calendar-modal-actions > button,
      .calendar-modal-actions > a {
        display:inline-flex;
        align-items:center;
        justify-content:center;
        height:36px!important;
        min-height:36px!important;
        min-width:112px;
        padding:0 16px!important;
        border-width:1px!important;
        border-style:solid!important;
        border-radius:8px!important;
        font-size:13px!important;
        font-weight:600!important;
        line-height:1!important;
        box-shadow:none!important;
        text-decoration:none!important;
        white-space:nowrap;
      }
      @media(max-width:560px) {
        .calendar-modal-actions > button,
        .calendar-modal-actions > a {
          flex:1 1 calc(50% - 8px);
          min-width:0;
        }
      }
    `}</style>
    {entregaComSaldo.dialogo}
  </main></AppShell>
}







