"use client";
import {useEffect,useState} from "react";
type Theme="light"|"dark"|"auto";
export default function ThemeControl(){
 const [theme,setTheme]=useState<Theme>("auto"),[key,setKey]=useState("");
 useEffect(()=>{
  let active=true;let cleanup=()=>{};
  const setup=(userId:string)=>{
   if(!active||!userId)return;
   const k='fdc-theme-'+userId;setKey(k);
   const media=window.matchMedia('(prefers-color-scheme: dark)');
   const update=()=>{let value:Theme='auto';try{const saved=localStorage.getItem(k);if(saved==='light'||saved==='dark')value=saved;}catch{}
    setTheme(value);document.documentElement.dataset.theme=value==='auto'?(media.matches?'dark':'light'):value;
   };update();media.addEventListener('change',update);window.addEventListener('fdc-theme-change',update);window.addEventListener('storage',update);
   cleanup=()=>{media.removeEventListener('change',update);window.removeEventListener('fdc-theme-change',update);window.removeEventListener('storage',update);};
  };
  const userId=document.documentElement.dataset.themeUser;
  if(userId)setup(userId);
  else fetch('/api/auth/me',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(user=>{if(user?.userId)setup(user.userId);}).catch(()=>{});
  return()=>{active=false;cleanup();};
 },[]);
 return <label className="theme-control"><span>Tema</span><select aria-label="Tema do sistema" value={theme} disabled={!key} onChange={e=>{try{localStorage.setItem(key,e.target.value);}catch{}window.dispatchEvent(new Event('fdc-theme-change'));}}><option value="light">Claro</option><option value="dark">Escuro</option><option value="auto">Automático</option></select></label>;
}
