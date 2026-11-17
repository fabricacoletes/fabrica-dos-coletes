"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type ActionIcon="edit"|"delete"|"view"|"approve"|"payment"|"enter"|"adjust"|"open"|"whatsapp";

export type ActionItem={
  label:string;
  icon?:ActionIcon;
  tone?:"default"|"primary"|"danger"|"success"|"warning"|"black";
  onClick?:()=>void;
  href?:string;
  confirmTitle?:string;
  confirmMessage?:string;
};

function GearIcon(){
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-4v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3v-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1L7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V3h4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.1v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>;
}

function Icon({name}:{name:ActionIcon}){
  const common={viewBox:"0 0 24 24","aria-hidden":true};
  if(name==="edit")return <svg {...common}><path d="M5 3h10l4 4v14H5Z"/><path d="M14 3v5h5"/><path d="m9 16 5.7-5.7 2 2L11 18H9Z"/></svg>;
  if(name==="delete")return <svg {...common}><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>;
  if(name==="view")return <svg {...common}><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.5"/></svg>;
  if(name==="approve")return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16.5 9"/></svg>;
  if(name==="payment")return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 15h4"/></svg>;
  if(name==="enter")return <svg {...common}><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>;
  if(name==="adjust")return <svg {...common}><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>;
  if(name==="whatsapp")return <svg {...common}><path d="M12 3a9 9 0 0 0-7.7 13.7L3 21l4.5-1.2A9 9 0 1 0 12 3Z"/><path d="M8.8 7.9c-.2-.5-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.2.2 2 3.2 5 4.4 2.5.9 3 .7 3.5.6.5-.1 1.7-.7 2-1.4.2-.6.2-1.2.1-1.3-.1-.2-.3-.2-.6-.4l-1.8-.8c-.3-.1-.5-.2-.8.2-.2.4-.8 1.1-1 1.3-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.8-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.6l.5-.6c.2-.2.2-.4.4-.6.1-.2.1-.4 0-.6l-.8-1.8Z"/></svg>;
  return <svg {...common}><path d="M8 5h11v11M19 5 7 17"/><path d="M5 8v11h11"/></svg>;
}

export default function ActionsMenu({items}:{items:ActionItem[]}){
  const triggerRef=useRef<HTMLButtonElement>(null);
  const menuRef=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const [pos,setPos]=useState({top:0,left:0});
  const [confirming,setConfirming]=useState<ActionItem|null>(null);

  useEffect(()=>{
    if(!confirming)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setConfirming(null);};
    document.addEventListener("keydown",escape);return ()=>document.removeEventListener("keydown",escape);
  },[confirming]);

  function updatePosition(){
    const trigger=triggerRef.current;
    if(!trigger)return;
    const r=trigger.getBoundingClientRect();
    const width=190;
    const height=Math.max(54,items.length*40+16);
    let left=Math.max(8,Math.min(r.right-width,window.innerWidth-width-8));
    let top=r.bottom+6;
    if(top+height>window.innerHeight-8)top=Math.max(8,r.top-height-6);
    setPos({top,left});
  }

  function toggle(){
    if(open){
      setOpen(false);
      return;
    }
    updatePosition();
    setOpen(true);
  }

  function execute(item:ActionItem){
    setOpen(false);
    if(item.confirmMessage||item.icon==="delete"||item.tone==="danger"){
      setConfirming({...item,confirmMessage:item.confirmMessage||"Deseja excluir este registro?"});
      return;
    }
    if(item.href){
      window.location.assign(item.href);
      return;
    }
    item.onClick?.();
  }

  useEffect(()=>{
    if(!open)return;
    const onPointerDown=(e:PointerEvent)=>{
      const target=e.target as Node;
      if(triggerRef.current?.contains(target)||menuRef.current?.contains(target))return;
      setOpen(false);
    };
    const reposition=()=>updatePosition();
    document.addEventListener("pointerdown",onPointerDown);
    window.addEventListener("resize",reposition);
    window.addEventListener("scroll",reposition,true);
    return ()=>{
      document.removeEventListener("pointerdown",onPointerDown);
      window.removeEventListener("resize",reposition);
      window.removeEventListener("scroll",reposition,true);
    };
  },[open,items.length]);

  return <>
    <button
      ref={triggerRef}
      type="button"
      className="bp-actions-trigger"
      aria-label="Abrir ações"
      aria-expanded={open}
      onClick={toggle}
     data-ui-action="neutral">
      <GearIcon/><span>Ações</span><span className="bp-actions-caret">▾</span>
    </button>

    {open&&typeof document!=="undefined"?createPortal(
      <div
        ref={menuRef}
        className="bp-actions-menu bp-actions-menu-portal"
        role="menu"
        style={{"--actions-top":pos.top+"px","--actions-left":pos.left+"px"} as React.CSSProperties}
      >
        {[...items].sort((a,b)=>Number(a.icon==="delete"||a.tone==="danger")-Number(b.icon==="delete"||b.tone==="danger")).map((item,index)=>
          <button
            key={index}
            type="button"
            role="menuitem"
            className={"bp-action-item "+(item.tone==="danger"?"danger":item.tone==="primary"?"primary":item.tone==="success"?"success":item.tone==="warning"?"warning":item.tone==="black"?"black":"")}
            onClick={()=>execute(item)}
           data-ui-action={item.icon==="delete"||item.tone==="danger"?"delete":"neutral"}>
            <Icon name={item.icon||"open"}/><span>{item.label}</span>
          </button>
        )}
      </div>,
      document.body
    ):null}

    {confirming&&typeof document!=="undefined"?createPortal(
      <div className="modal-backdrop bp-confirm-backdrop" onMouseDown={()=>setConfirming(null)}>
        <div role="dialog" aria-modal="true" aria-label="Confirmar exclusão" className="modal bp-confirm-modal" onMouseDown={e=>e.stopPropagation()}>
          <h2>{confirming.confirmTitle||"Confirmar Exclusão"}</h2>
          <p>{confirming.confirmMessage}</p>
          <small className="bp-confirm-warning">Esta ação não pode ser desfeita.</small>
          <div className="modal-footer">
            <button autoFocus type="button" onClick={()=>setConfirming(null)} data-ui-action="neutral">Cancelar</button>
            <button type="button" className="bp-danger-button" onClick={()=>{
              const fn=confirming.onClick;
              setConfirming(null);
              setTimeout(()=>fn?.(),0);
            }} data-ui-action="delete">Excluir</button>
          </div>
        </div>
      </div>,
      document.body
    ):null}
  </>;
}

