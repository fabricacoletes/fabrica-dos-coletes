"use client";
import {useEffect,useRef} from 'react';
export default function RetomarAtendimentoModal({ocupado,erro,aviso,onCancelar,onRetomar}:{ocupado:boolean;erro:string;aviso:string;onCancelar:()=>void;onRetomar:()=>void}){
 const dialog=useRef<HTMLDivElement>(null),cancelar=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const anterior=document.activeElement as HTMLElement|null;cancelar.current?.focus();return()=>anterior?.focus();},[]);
 return <div className="modal-backdrop" style={{zIndex:1200}}>
  <div ref={dialog} className="modal" role="dialog" aria-modal="true" aria-labelledby="retomar-atendimento-titulo" style={{maxWidth:460,width:'calc(100% - 32px)'}} onKeyDown={e=>{
   if(e.key==='Escape'&&!ocupado){e.preventDefault();onCancelar();}
   if(e.key==='Tab'){const botoes=Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[]);const primeiro=botoes[0],ultimo=botoes[botoes.length-1];if(e.shiftKey&&document.activeElement===primeiro){e.preventDefault();ultimo?.focus();}else if(!e.shiftKey&&document.activeElement===ultimo){e.preventDefault();primeiro?.focus();}}
  }}>
   <h2 id="retomar-atendimento-titulo" style={{fontSize:20,lineHeight:1.45,margin:'0 0 20px'}}>Prazo de 24 horas encerrado. Deseja retomar o atendimento?</h2>
   {erro?<p role="alert" style={{color:'#dc2626',lineHeight:1.5}}>{erro}</p>:null}
   {aviso?<p role="status" style={{lineHeight:1.5}}>{aviso}</p>:null}
   <div className="modal-footer" style={{display:'flex',justifyContent:'flex-end',gap:12,marginTop:24}}>
    <button ref={cancelar} type="button" className="button-secondary" disabled={ocupado} onClick={onCancelar} style={{minWidth:110,height:38}} data-ui-action="neutral">Cancelar</button>
    <button type="button" className="primary" disabled={ocupado||Boolean(aviso)} onClick={onRetomar} style={{minWidth:110,height:38}} data-ui-action="neutral">{ocupado?'Retomando...':'Retomar'}</button>
   </div>
  </div>
 </div>;
}

