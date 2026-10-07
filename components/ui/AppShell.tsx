"use client";

import { ReactNode, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type IconName =
  | "home" | "chat" | "calendar" | "quote" | "sales" | "users" | "truck"
  | "seller" | "box" | "stock" | "factory" | "money" | "file" | "chart" | "settings";

const SIDEBAR_LOGO="data:image/webp;base64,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";

const menu:{label:string;href:string;icon:IconName}[] = [
  {label:"Dashboard",href:"/",icon:"home"},
  {label:"What's App",href:"/whatsapp",icon:"chat"},
  {label:"Calendário",href:"/calendario",icon:"calendar"},
  {label:"Orçamentos",href:"/orcamentos",icon:"quote"},
  {label:"Vendas",href:"/vendas",icon:"sales"},
  {label:"Produção",href:"/producao",icon:"factory"},
  {label:"Clientes",href:"/clientes",icon:"users"},
  {label:"Produtos",href:"/produtos",icon:"box"},
  {label:"Estoque",href:"/estoque",icon:"stock"},
  {label:"Fornecedores",href:"/fornecedores",icon:"truck"},
  {label:"Financeiro",href:"/financeiro",icon:"money"},
  {label:"Fiscal",href:"/fiscal",icon:"file"},
  {label:"Relatórios",href:"/relatorios",icon:"chart"},
  {label:"Vendedores",href:"/vendedores",icon:"seller"},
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
    truck:<><path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    seller:<><circle cx="12" cy="8" r="3.5"/><path d="M5 21c0-4.5 2.8-7 7-7s7 2.5 7 7"/></>,
    box:<><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></>,
    stock:<><path d="M4 5h16v14H4z"/><path d="M4 9h16M8 13h3"/></>,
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

  return <div className="app-frame">
    <aside className={"app-sidebar "+(open?"is-open":"")}>
      <div className="sidebar-close-row">
        <button type="button" className="sidebar-close" onClick={()=>setOpen(false)} aria-label="Fechar menu">×</button>
      </div>

      <div className="sidebar-brand">
        <img className="sidebar-brand-logo" src={SIDEBAR_LOGO} alt="Fábrica dos Coletes"/>
      </div>

      <nav className="sidebar-nav">
        {menu.map(item=>{
          const active=item.href!=="#" && (pathname===item.href || (item.href!=="/" && pathname.startsWith(item.href+"/")));
          return <a key={item.label} href={item.href} className={active?"active":""} onClick={()=>setOpen(false)}>
            <Icon name={item.icon}/><span>{item.label}</span>
          </a>
        })}
      </nav>
    </aside>

    {open?<button className="sidebar-overlay" aria-label="Fechar menu" onClick={()=>setOpen(false)}/>:null}

    <div className="app-main">
      <header className="app-topbar">
        <div className="topbar-left">
          <button className="mobile-menu" aria-label="Abrir menu" onClick={()=>setOpen(true)}>☰</button>
          <span className="topbar-title">{title||"Painel de Controle"}</span>
        </div>

        <div className="topbar-actions">
          {pathname!=="/"?<button className="topbar-back bp-back-button" type="button" onClick={()=>router.back()} aria-label="Voltar"><span className="bp-back-arrow">←</span><span>Voltar</span></button>:null}
          <button className="topbar-icon" type="button" aria-label="Notificações" title="Notificações">🔔</button>
          <span className="topbar-user">Olá, <strong>Equipe</strong></span>
          <form action="/api/auth/logout" method="post">
            <button className="topbar-pill danger" type="submit">Sair</button>
          </form>
        </div>
      </header>
      {children}
    </div>
  </div>
}
