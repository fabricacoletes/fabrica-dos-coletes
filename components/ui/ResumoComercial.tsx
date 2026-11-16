"use client";
import {ReactNode,useEffect,useState} from "react";

/** Hidden until the authenticated server confirms the account may see these cards. */
export default function ResumoComercial({children,className="summary-strip"}:{children:ReactNode;className?:string}){
 const [visivel,setVisivel]=useState(false);
 useEffect(()=>{
  let ativo=true;
  fetch("/api/auth/me",{cache:"no-store"})
   .then(async r=>r.ok?await r.json():null)
   .then(d=>{if(ativo)setVisivel(d?.pode_ver_resumos_comerciais===true);})
   .catch(()=>{if(ativo)setVisivel(false);});
  return ()=>{ativo=false;};
 },[]);
 return visivel?<div className={className}>{children}</div>:null;
}
