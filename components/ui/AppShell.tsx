"use client";

import { ReactNode, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type IconName =
  | "home" | "chat" | "calendar" | "quote" | "sales" | "users" | "truck"
  | "seller" | "box" | "stock" | "factory" | "money" | "file" | "chart" | "settings";

const menu:{label:string;href:string;icon:IconName}[] = [
  {label:"Dashboard",href:"/",icon:"home"},
  {label:"What's App",href:"/whatsapp",icon:"chat"},
  {label:"Calendário",href:"/calendario",icon:"calendar"},
  {label:"Orçamentos",href:"/orcamentos",icon:"quote"},
  {label:"Vendas",href:"/vendas",icon:"sales"},
  {label:"Clientes",href:"/clientes",icon:"users"},
  {label:"Fornecedores",href:"/fornecedores",icon:"truck"},
  {label:"Vendedores",href:"/vendedores",icon:"seller"},
  {label:"Produtos",href:"/produtos",icon:"box"},
  {label:"Estoque",href:"/estoque",icon:"stock"},
  {label:"Produção",href:"/producao",icon:"factory"},
  {label:"Financeiro",href:"/financeiro",icon:"money"},
  {label:"Fiscal",href:"/fiscal",icon:"file"},
  {label:"Relatórios",href:"/relatorios",icon:"chart"},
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
        <img className="sidebar-company-logo" src="data:image/webp;base64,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" alt="Fábrica dos Coletes"/>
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
