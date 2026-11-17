"use client";
import {useEffect,useState} from "react";
const size=(n:number)=>n>=1e9?(n/1e9).toFixed(2)+" GB":(n/1e6).toFixed(1)+" MB";
export default function StorageProtection(){
 const [data,setData]=useState<any>(null),[working,setWorking]=useState(false),[message,setMessage]=useState("");
 async function load(){try{const r=await fetch("/api/sistema/arquivos-privados",{cache:"no-store"});if(r.ok)setData(await r.json());}catch{}}
 useEffect(()=>{load();const t=setInterval(load,60000);return()=>clearInterval(t);},[]);
 async function migrate(){setWorking(true);setMessage("Copiando e conferindo os arquivos...");let total=0,bytes=0;
 try{for(let i=0;i<100;i++){
  const r=await fetch("/api/sistema/arquivos-privados",{method:"POST"});const d=await r.json();if(!r.ok)throw Error(d.erro||"Falha na migração");
  total+=d.moved||0;bytes+=d.freedBytes||0;setMessage(total+" arquivos migrados; "+size(bytes)+" liberados neste processamento.");await load();
  if(d.busy){setMessage("A migração automática já está em andamento. Atualize o diagnóstico em instantes.");break;}
  if(d.failed){setMessage(total+" arquivos migrados. "+d.failed+" arquivo(s) não puderam ser migrados e foram preservados localmente.");break;}
  if(!d.remaining||!d.moved)break;
 }}catch(e:any){setMessage(e.message);}finally{setWorking(false);await load();}}
 return <section className="bp-panel" style={{padding:20,margin:"20px 0"}}>
  <h2>Proteção do armazenamento</h2>
  <p>Fotos, vídeos, áudios e documentos ficam em armazenamento privado. Conteúdos iguais compartilham uma cópia; o histórico e os vínculos são mantidos.</p>
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:12}}>
   {[{name:"Uploads do sistema",v:data?.web},{name:"Serviço do WhatsApp",v:data?.worker?.volume}].map(({name,v})=><div key={name} style={{border:"1px solid #ddd",borderRadius:10,padding:16,background:!v?"#f8fafc":v.percent>=85?"#fff1f2":v.percent>=70?"#fffbeb":"#f0fdf4"}}>
    <strong>{name}</strong><p>{v?size(v.used)+" / "+size(v.total)+" ("+v.percent+"%)":"Aguardando diagnóstico"}</p>
    {v?<progress max="100" value={v.percent} style={{width:"100%"}}/>:null}
    {v?.percent>=95?<p role="alert">Crítico: ampliar o espaço imediatamente.</p>:v?.percent>=85?<p role="alert">Atenção: volume próximo do limite.</p>:v?.percent>=70?<p>Uso acima de 70%: acompanhar o crescimento.</p>:null}
   </div>)}
  </div>
  {data?.files?<p><strong>{data.files.configured?"Armazenamento privado ativo":"Armazenamento privado ainda não configurado"}</strong><br/>{data.files.files} arquivos protegidos · {size(data.files.uniqueBytes)} armazenados · {size(data.files.freedBytes)} liberados do volume local.</p>:null}
  <p>A migração confere o conteúdo antes de liberar a cópia local. Comprovantes e arquivos dos pedidos continuam disponíveis. Sessões do WhatsApp ficam preservadas.</p>
  <button className="primary" disabled={working||!data?.files?.configured} onClick={migrate} title={"Migrar arquivos existentes"} data-ui-action="neutral">{working?"Migrando e verificando...":"Migrar arquivos"}</button>
  <button style={{marginLeft:10}} disabled={working} onClick={load} title={"Atualizar utilização"} data-ui-action="neutral">Atualizar</button>
  {message?<p role="status">{message}</p>:null}
  {data?.samples?.length?<p>Conferir anexos migrados: {data.samples.map((s:any,i:number)=><a key={s.id} href={"/api/whatsapp/midia/"+s.id} target="_blank" rel="noopener noreferrer" style={{marginRight:12}}>Abrir {s.tipo==="VIDEO"?"vídeo":s.tipo==="IMAGE"?"imagem":s.tipo==="AUDIO"?"áudio":"documento"} {i+1}</a>)}</p>:null}
 </section>;
}

