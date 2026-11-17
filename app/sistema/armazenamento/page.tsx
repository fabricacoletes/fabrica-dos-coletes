"use client";
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";
import {useState} from "react";
import StorageProtection from "@/components/StorageProtection";
import AppShell from "@/components/ui/AppShell";

type Report={ok:boolean;root:string;totalBytes:number;totalFiles:number;capacityBytes:number|null;folders:{path:string;bytes:number;files:number}[];subfolders?:{path:string;bytes:number;files:number}[];
browserComponents?:{path:string;bytes:number;files:number}[];
browserComponentsPotentialBytes?:number;browserComponentsCanBeDeletedNow?:boolean;
whatsappMedia?:Record<string,{bytes:number;files:number}>;cleanupCandidates:{path:string;bytes:number;ageDays:number}[];cleanupCandidateBytes:number;truncated:boolean;errors:string[];erro?:string};
const size=(n:number)=>n>=1024*1024?(n/1024/1024).toFixed(2)+" MB":n>=1024?(n/1024).toFixed(1)+" KB":n+" bytes";
export default function StoragePage(){
 const [data,setData]=useState<Report|null>(null);
 const [working,setWorking]=useState(false);
 const [message,setMessage]=useState("");
 async function scan(){
  setWorking(true);setMessage("");
  try{
   const r=await fetch("/api/sistema/armazenamento",{cache:"no-store"});
   const d=await r.json();
   if(!r.ok)throw new Error(d.erro||"Falha no diagnóstico");
   setData(d);
  }catch(e:any){setMessage(String(e.message||e));}
  finally{setWorking(false);}
 }
 async function cleanup(){
  if(!data?.cleanupCandidates?.length)return;
  if(!await confirmarExclusao("Limpar somente arquivos temporários (.tmp, .temp, .part e .partial) com mais de 7 dias? Sessões e pastas protegidas não serão excluídas."))return;
  setWorking(true);
  try{
   const r=await fetch("/api/sistema/armazenamento",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmacao:"LIMPAR_TEMPORARIOS_ANTIGOS"})});
   const d=await r.json();
   if(!r.ok)throw new Error(d.erro||"Falha na limpeza");
   setMessage("Limpeza concluída: "+d.removed+" arquivo(s), "+size(d.freedBytes)+" liberados.");
   await scan();
  }catch(e:any){setMessage(String(e.message||e));}finally{setWorking(false);}
 }
 return <AppShell title="Armazenamento"><main style={{padding:24,maxWidth:1000}}>
  <h1>Diagnóstico do armazenamento</h1>
  <StorageProtection/>
  <p>Volume Web em /data/uploads. Sessões do WhatsApp, comprovantes, documentos e arquivos dos clientes ficam protegidos.</p>
  <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
   <button className="primary" disabled={working} onClick={scan} data-ui-action="neutral">{working?"Verificando...":"Analisar volume"}</button>
   <button disabled={working||!data?.cleanupCandidates?.length} onClick={cleanup} title={"Limpar temporários seguros"} data-ui-action="neutral">Limpar temporários</button>
  </div>
  {message?<p role="status">{message}</p>:null}
  {data?<section style={{marginTop:24}}>
   <h2>Arquivos analisados: {data.totalFiles}</h2>
   <p>Ocupação identificada nas pastas: <strong>{size(data.totalBytes)}</strong>. Candidatos para limpeza: <strong>{size(data.cleanupCandidateBytes)}</strong>.</p>
   {data.truncated?<p>A leitura atingiu o limite de entradas; verificação incompleta.</p>:null}
   <h3>Pastas (maiores primeiro)</h3>
   <table style={{width:"100%",borderCollapse:"collapse"}}><thead><tr><th align="left">Pasta</th><th align="right">Arquivos</th><th align="right">Tamanho</th></tr></thead>
   <tbody>{data.folders.map(f=><tr key={f.path}><td style={{padding:8,borderBottom:"1px solid #ddd"}}>{f.path}</td><td align="right">{f.files}</td><td align="right">{size(f.bytes)}</td></tr>)}</tbody></table>
   <h3>Detalhamento das subpastas</h3>
   <p>Use este detalhamento para identificar o conteúdo que ocupa espaço. Não apague perfis ou sessões autenticadas.</p>
   <table style={{width:"100%",borderCollapse:"collapse"}}><thead><tr><th align="left">Subpasta</th><th align="right">Arquivos</th><th align="right">Tamanho</th></tr></thead>
   <tbody>{(data.subfolders||[]).map(f=><tr key={f.path}><td style={{padding:8,borderBottom:"1px solid #ddd"}}>{f.path}</td><td align="right">{f.files}</td><td align="right">{size(f.bytes)}</td></tr>)}</tbody></table>
   <h3>Componentes do navegador (análise preventiva)</h3>
   <p>Alguns componentes podem ser baixados novamente pelo Chromium, mas não devem ser removidos enquanto o navegador estiver em uso. Esta tela apenas estima o espaço; nenhuma sessão será excluída.</p>
   <p>Espaço identificado nesses componentes: <strong>{size(data.browserComponentsPotentialBytes||0)}</strong>.</p>
   <table style={{width:"100%"}}><tbody>{(data.browserComponents||[]).map(c=><tr key={c.path}><td>{c.path}</td><td align="right">{size(c.bytes)}</td></tr>)}</tbody></table>
   <h3>Arquivos da pasta WhatsApp</h3>
   <p>As mídias podem estar vinculadas a mensagens e documentos. Não há exclusão automática nesta categoria.</p>
   <table style={{width:"100%"}}><tbody>{Object.entries(data.whatsappMedia||{}).map(([name,item])=><tr key={name}><td>{({images:"Imagens",videos:"Vídeos",documents:"Documentos",other:"Outros",older30Days:"Mais de 30 dias",older90Days:"Mais de 90 dias"} as Record<string,string>)[name]||name}</td><td align="right">{item.files} arquivos</td><td align="right">{size(item.bytes)}</td></tr>)}</tbody></table>
   <h3>Arquivos temporários com mais de 7 dias</h3>
   {data.cleanupCandidates.length?<table style={{width:"100%"}}><tbody>{data.cleanupCandidates.map(f=><tr key={f.path}><td>{f.path}</td><td align="right">{size(f.bytes)}</td><td align="right">{f.ageDays} dias</td></tr>)}</tbody></table>:<p>Nenhum temporário elegível encontrado. Não é seguro excluir outras pastas automaticamente.</p>}
   {data.errors.length?<p>Erros de leitura: {data.errors.join("; ")}</p>:null}
  </section>:null}
 </main></AppShell>;
}

