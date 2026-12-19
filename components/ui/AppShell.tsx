"use client";

import ThemeControl from "@/components/ThemeControl";
import { ReactNode, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type IconName =
  | "home" | "chat" | "calendar" | "quote" | "sales" | "users"
  | "seller" | "box" | "factory" | "money" | "file" | "chart" | "settings";

const menu:{label:string;href:string;icon:IconName}[] = [
  {label:"Dashboard",href:"/",icon:"home"},
  {label:"What's App",href:"/whatsapp",icon:"chat"},
  {label:"Calendário",href:"/calendario",icon:"calendar"},
  {label:"Orçamentos",href:"/orcamentos",icon:"quote"},
  {label:"Vendas",href:"/vendas",icon:"sales"},
  {label:"Concluídos",href:"/concluidos",icon:"sales"},
  {label:"Clientes",href:"/clientes",icon:"users"},
  {label:"Produtos",href:"/produtos",icon:"box"},
  {label:"Financeiro",href:"/financeiro",icon:"money"},
  {label:"Fiscal",href:"/fiscal",icon:"file"},
  {label:"Relatórios",href:"/relatorios",icon:"chart"},
  {label:"Vendedores",href:"/vendedores",icon:"seller"},
  {label:"Ajuda",href:"/ajuda",icon:"chat"},
  {label:"Configurações",href:"/configuracoes",icon:"settings"},
];

function Icon({name}:{name:IconName}){
  const common={width:16,height:16,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.9,strokeLinecap:"round" as const,strokeLinejoin:"round" as const};
  const paths:Record<IconName,ReactNode>={
    home:<><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M9 20v-6h6v6"/></>,
    chat:<><path d="M5 18.5 3.5 21l.7-4A8 8 0 1 1 7 19.2"/><path d="M8 11h8M8 14h5"/></>,
    calendar:<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></>,
    quote:<><path d="M6 4h12a2 2 0 0 1 2 2v14H4V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8M8 13h6M8 17h4"/></>,
    sales:<><path d="M5 3h14v18H5z"/><path d="M8 7h8M8 11h8M8 15h5"/></>,
    users:<><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M14 15c3.5 0 6 1.5 6 5"/></>,
    seller:<><circle cx="12" cy="8" r="3.5"/><path d="M5 21c0-4.5 2.8-7 7-7s7 2.5 7 7"/></>,
    box:<><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></>,
    factory:<><path d="M3 21V10l6 3V8l6 3V5l6 4v12Z"/><path d="M7 17h2M12 17h2M17 17h2"/></>,
    money:<><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5c-1-.8-2-1-3.2-1-1.7 0-3 .8-3 2.1 0 3.2 6.2 1.5 6.2 4.6 0 1.4-1.4 2.3-3.3 2.3-1.3 0-2.5-.4-3.5-1.2M12 6v12"/></>,
    file:<><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></>,
    chart:<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>,
    settings:<><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-4v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3v-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1L7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V3h4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.1v4H21a1.7 1.7 0 0 0-1.6 1Z"/></>,
  };
  return <svg {...common}>{paths[name]}</svg>;
}

export default function AppShell({children,title}:{children:ReactNode;title?:string}){
  const pathname=usePathname();
  const router=useRouter();
  const [open,setOpen]=useState(false);
  const [expanded,setExpanded]=useState(false);

  useEffect(()=>{
    try { setExpanded(localStorage.getItem("fdc-sidebar-expanded")==="true"); } catch {}
  },[]);

  function toggleDesktopMenu(){
    const next=!expanded;
    setExpanded(next);
    try { localStorage.setItem("fdc-sidebar-expanded",String(next)); } catch {}
  }
  const [nomeUsuario,setNomeUsuario]=useState("");

  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/auth/me",{cache:"no-store",signal:controller.signal})
      .then(r=>r.ok?r.json():null)
      .then(d=>{if(typeof d?.nome==="string")setNomeUsuario(d.nome.trim().split(/\s+/)[0]||"");})
      .catch(()=>{});
    return ()=>controller.abort();
  },[]);

  useEffect(()=>{
    if(!open) return;
    const close=(event:KeyboardEvent)=>{if(event.key==="Escape") setOpen(false);};
    window.addEventListener("keydown",close);
    return ()=>window.removeEventListener("keydown",close);
  },[open]);

  return <div className={expanded?"app-frame sidebar-expanded":"app-frame"}>
    <aside id="app-navigation" className={"app-sidebar "+(open?"is-open":"")}>
      <div className="sidebar-close-row">
        <button type="button" className="sidebar-close" onClick={()=>setOpen(false)} aria-label="Fechar menu" data-ui-icon="true" data-ui-action="neutral">×</button>
      </div>

      <div className="sidebar-brand">
        <img className="sidebar-brand-logo" src="/sidebar-logo.svg" alt="Fábrica dos Coletes"/>
      </div>

      <nav className="sidebar-nav" aria-label="Navegação principal">
        {menu.map(item=>{
          const active=item.href!=="#" && (pathname===item.href || (item.href!=="/" && pathname.startsWith(item.href+"/")));
          return <a key={item.label} href={item.href} className={active?"active":""} aria-current={active?"page":undefined} aria-label={item.label} title={item.label} onClick={()=>setOpen(false)}>
            <Icon name={item.icon}/><span>{item.label}</span>
          </a>
        })}
      </nav>
    </aside>

    {open?<button className="sidebar-overlay" aria-label="Fechar menu" onClick={()=>setOpen(false)}/>:null}

    <div className="app-main">
      <header className="app-topbar">
        <div className="topbar-left">
          <button type="button" className="mobile-menu" aria-controls="app-navigation" aria-expanded={open} aria-label={open?"Recolher menu":"Expandir menu"} title={open?"Recolher menu lateral":"Expandir menu lateral"} onClick={()=>setOpen(v=>!v)} data-ui-icon="true" data-ui-action="neutral">☰</button>
          <button type="button" className="desktop-sidebar-toggle" aria-controls="app-navigation" aria-expanded={expanded} aria-label={expanded?"Recolher menu lateral":"Expandir menu lateral"} onClick={toggleDesktopMenu} data-ui-icon="true" data-ui-action="neutral">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>
            </svg>
          </button>
          <span className="topbar-title">{title||"Painel de Controle"}</span>
        </div>

        <div className="topbar-actions">
          <a className="topbar-pill" href={"/ajuda?origem="+encodeURIComponent(pathname)} title="Pedir ajuda com esta tela" data-ui-action="neutral">? Ajuda</a>
          <ThemeControl/>
          {pathname!=="/"?<button className="topbar-back bp-back-button" type="button" onClick={()=>router.back()} aria-label="Voltar" data-ui-action="neutral"><span className="bp-back-arrow">←</span><span>Voltar</span></button>:null}
          <button className="topbar-icon" type="button" aria-label="Notificações" title="Notificações" data-ui-icon="true" data-ui-action="neutral">🔔</button>
          <span className="topbar-user">Olá{nomeUsuario?<>, <strong>{nomeUsuario}</strong></>:null}</span>
          <form action="/api/auth/logout" method="post">
            <button className="topbar-pill danger" type="submit" data-ui-action="neutral">Sair</button>
          </form>
        </div>
      </header>
      {children}
    </div>
  </div>
}



