"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type ActionIcon = "edit"|"delete"|"view"|"approve"|"payment"|"enter"|"adjust"|"open";

type ActionItem = {
  label:string;
  icon?:ActionIcon;
  tone?:"default"|"primary"|"danger";
  onClick?:()=>void;
  href?:string;
  confirmTitle?:string;
  confirmMessage?:string;
};

function GearIcon(){
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-4v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3v-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1L7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V3h4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.1v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>;
}

function Icon({name}:{name:ActionIcon}){
  const common={viewBox:"0 0 24 24","aria-hidden":true};
  if(name==="edit") return <svg {...common}><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m14 8 3 3M4 4h8M4 8h6"/></svg>;
  if(name==="delete") return <svg {...common}><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>;
  if(name==="view") return <svg {...common}><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.5"/></svg>;
  if(name==="payment") return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 15h4"/></svg>;
  if(name==="approve") return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16.5 9"/></svg>;
  if(name==="enter") return <svg {...common}><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>;
  if(name==="adjust") return <svg {...common}><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>;
  return <svg {...common}><path d="M8 5h11v11M19 5 7 17"/><path d="M5 8v11h11"/></svg>;
}

export default function ActionsMenu({items}:{items:ActionItem[]}){
  const [open,setOpen]=useState(false);
  const [confirming,setConfirming]=useState<ActionItem|null>(null);
  const [menuPos,setMenuPos]=useState<{top:number;left:number;width:number}|null>(null);
  const ref=useRef<HTMLDivElement>(null);
  const menuRef=useRef<HTMLDivElement>(null);

  useEffect(()=>{
    function close(e:MouseEvent){
      const target=e.target as Node;
      if(ref.current?.contains(target)||menuRef.current?.contains(target))return;
      setOpen(false);
    }
    document.addEventListener("mousedown",close);
    return ()=>document.removeEventListener("mousedown",close);
  },[]);

  useEffect(()=>{
    if(!open)return;

    const reposition=()=>{
      const trigger=ref.current?.getBoundingClientRect();
      if(!trigger)return;

      const menuWidth=180;
      const estimatedHeight=Math.max(46,items.length*40+12);
      const gap=6;
      const margin=8;

      let left=trigger.right-menuWidth;
      left=Math.max(margin,Math.min(left,window.innerWidth-menuWidth-margin));

      let top=trigger.bottom+gap;
      if(top+estimatedHeight>window.innerHeight-margin){
        top=Math.max(margin,trigger.top-estimatedHeight-gap);
      }

      setMenuPos({top,left,width:menuWidth});
    };

    reposition();
    window.addEventListener("resize",reposition);
    window.addEventListener("scroll",reposition,true);
    return ()=>{
      window.removeEventListener("resize",reposition);
      window.removeEventListener("scroll",reposition,true);
    };
  },[open,items.length]);

  function trigger(item:ActionItem){
    setOpen(false);
    if(item.confirmMessage){setConfirming(item);return}
    item.onClick?.();
  }

  return <>
    <div className="bp-actions" ref={ref}>
      <button type="button" className="bp-actions-trigger" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>
        <GearIcon/><span>Ações</span><b>⌄</b>
      </button>
    </div>

    {open&&menuPos&&typeof document!=="undefined"?createPortal(
      <div
        ref={menuRef}
        className="bp-actions-menu bp-actions-menu-portal"
        style={{top:menuPos.top,left:menuPos.left,width:menuPos.width}}
      >
        {items.map((item,index)=>{
          const cls="bp-action-item "+(item.tone==="danger"?"danger":item.tone==="primary"?"primary":"");
          const content=<><Icon name={item.icon||"open"}/><span>{item.label}</span></>;
          return item.href
            ?<a key={index} className={cls} href={item.href}>{content}</a>
            :<button key={index} type="button" className={cls} onClick={()=>trigger(item)}>{content}</button>
        })}
      </div>,
      document.body
    ):null}

    {confirming?<div className="modal-backdrop" onMouseDown={()=>setConfirming(null)}>
      <div className="modal bp-confirm-modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="bp-confirm-icon"><Icon name="delete"/></div>
        <h2>{confirming.confirmTitle||"Confirmar exclusão"}</h2>
        <p>{confirming.confirmMessage}</p>
        <small className="bp-confirm-warning">Esta ação não pode ser desfeita.</small>
        <div className="modal-footer">
          <button type="button" onClick={()=>setConfirming(null)}>Cancelar</button>
          <button type="button" className="bp-danger-button" onClick={()=>{const fn=confirming.onClick;setConfirming(null);fn?.()}}>Excluir</button>
        </div>
      </div>
    </div>:null}
  </>;
}
