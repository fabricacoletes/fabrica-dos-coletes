"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
type Autorizacao={autorizar_entrega_saldo?:boolean;motivo_entrega_saldo?:string;data_cobranca?:string};
export function useEntregaComSaldo(){
 const [pedido,setPedido]=useState<{numero:number;saldo:number}|null>(null);
 const [motivo,setMotivo]=useState(""),[data,setData]=useState("");
 const resolver=useRef<((value:Autorizacao|null)=>void)|null>(null);
 useEffect(()=>()=>{resolver.current?.(null);resolver.current=null;},[]);
 function terminar(value:Autorizacao|null){const resolve=resolver.current;resolver.current=null;setPedido(null);resolve?.(value);}
 async function solicitar(numero:number,total:number,pago:number):Promise<Autorizacao|null>{
   const saldo=Math.max(0,total-pago);
   if(saldo<=0.005)return {};
   if(resolver.current)return null;
   setMotivo("");setData("");setPedido({numero,saldo});
   return new Promise(resolve=>{resolver.current=resolve;});
 }
 const dialogo=pedido&&typeof document!=="undefined"?createPortal(
   <div className="modal-backdrop bs-page" style={{zIndex:10000}} onMouseDown={()=>terminar(null)}>
     <div className="modal" role="dialog" aria-modal="true" aria-labelledby="entrega-saldo-titulo" style={{maxWidth:520}} onMouseDown={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape")terminar(null);}}>
       <form onSubmit={e=>{e.preventDefault();terminar({autorizar_entrega_saldo:true,motivo_entrega_saldo:motivo,data_cobranca:data});}}>
         <h2 id="entrega-saldo-titulo">Entregar pedido #{pedido.numero} com saldo em aberto?</h2>
         <p>Faltam <strong>{pedido.saldo.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>. O pedido será marcado como Material entregue e o saldo continuará pendente para cobrança.</p>
         <label>Motivo (opcional)<textarea rows={2} maxLength={1000} value={motivo} onChange={e=>setMotivo(e.target.value)}/></label>
         <label>Data combinada para pagamento (opcional)<input type="date" value={data} onChange={e=>setData(e.target.value)}/></label>
         <div className="modal-footer"><button type="button" onClick={()=>terminar(null)} data-ui-action="neutral">Cancelar</button><button type="submit" className="primary" title={"Autorizar entrega com saldo em aberto"} data-ui-action="neutral">Autorizar entrega</button></div>
       </form>
     </div>
   </div>,document.body):null;
 return {solicitar,dialogo};
}

