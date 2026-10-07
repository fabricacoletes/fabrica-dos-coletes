import { ReactNode } from "react";

type Tone="primary"|"success"|"warning"|"accent"|"danger"|"secondary";
type Icon="cash"|"receive"|"pay"|"calendar"|"factory"|"check"|"file"|"error"|"users"|"sales"|"box";

function KpiIcon({name}:{name:Icon}){
  const common={
    viewBox:"0 0 24 24",
    "aria-hidden":true,
    fill:"none",
    stroke:"currentColor",
    strokeWidth:1.9,
    strokeLinecap:"round" as const,
    strokeLinejoin:"round" as const
  };
  if(name==="cash")return <svg {...common}><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9h1M17 15h1"/></svg>;
  if(name==="receive")return <svg {...common}><path d="M12 3v13M7 11l5 5 5-5"/><path d="M4 20h16"/></svg>;
  if(name==="pay")return <svg {...common}><path d="M12 17V4M7 9l5-5 5 5"/><path d="M4 20h16"/></svg>;
  if(name==="calendar")return <svg {...common}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>;
  if(name==="factory")return <svg {...common}><path d="M3 21V10l6 3V8l6 3V5l6 4v12Z"/><path d="M7 17h2M12 17h2M17 17h2"/></svg>;
  if(name==="check")return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16.5 9"/></svg>;
  if(name==="file")return <svg {...common}><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>;
  if(name==="error")return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>;
  if(name==="users")return <svg {...common}><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M14 15c3.5 0 6 1.5 6 5"/></svg>;
  if(name==="sales")return <svg {...common}><path d="M5 3h14v18H5z"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>;
  return <svg {...common}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>;
}

export default function KpiCard({label,value,tone="primary",icon}:{label:string;value:ReactNode;tone?:Tone;icon?:Icon}){
  return <div className={"bp-kpi-card "+tone}>
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
    {icon?<div className="bp-kpi-icon"><KpiIcon name={icon}/></div>:null}
  </div>;
}
