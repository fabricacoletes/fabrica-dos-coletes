"use client";
import {FormEvent,useEffect,useState} from "react";
import AppShell from "@/components/ui/AppShell";
import {companyFields} from "@/lib/company-input";
const labels:Record<string,string>={razao_social:"Razão social",nome_fantasia:"Nome fantasia",cnpj:"CNPJ",cep:"CEP",logradouro:"Logradouro",numero:"Número",complemento:"Complemento",bairro:"Bairro",cidade:"Cidade",uf:"UF",whatsapp:"WhatsApp",email:"E-mail da empresa"};
type CompanyForm=Record<string,string>;
export default function CompanyPage(){
 const [form,setForm]=useState<CompanyForm>({}),[version,setVersion]=useState(""),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[fixture,setFixture]=useState(false);
 const endpoint=()=>{const mode=new URLSearchParams(window.location.search).get("fixture");return "/api/configuracoes/empresa"+(mode===null?"":"?homologacao="+encodeURIComponent(mode))};
 async function load(){
  setLoading(true);setError("");setMessage("");setVersion("");
  try{const r=await fetch(endpoint(),{cache:"no-store"});const d=await r.json().catch(()=>null);
   if(!r.ok||!d||typeof d.versao!=="string"||!/^[a-f0-9]{32}$/.test(d.versao))throw Error(d?.erro||"Não foi possível carregar os dados da empresa.");
   setForm(Object.fromEntries(companyFields.map(key=>[key,String(d[key]??"")])));setVersion(d.versao);setFixture(d.ficticio===true);
  }catch(e){setError((e as Error).message)}finally{setLoading(false)}
 }
 useEffect(()=>{void load()},[]);
 async function save(event:FormEvent){
  event.preventDefault();if(saving||loading||!version)return;setSaving(true);setError("");setMessage("");
  try{const r=await fetch(endpoint(),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({...form,versao:version})});const d=await r.json().catch(()=>null);
   if(!r.ok||d?.ok!==true){if(r.status===409||r.status>=500)setVersion("");throw Error(d?.erro||"Não foi possível confirmar a gravação. Recarregue os dados para conferir antes de salvar novamente.")}
   await load();setMessage("Dados da empresa salvos.");
  }catch(e){setVersion("");setError((e as Error).message)}finally{setSaving(false)}
 }
 return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
  <div className="page-head bs-page-head"><div><h1>Dados da empresa</h1><p className="muted">Informações usadas nos documentos do sistema.</p></div><a className="button-secondary" href="/configuracoes">Voltar às configurações</a></div>
  {fixture&&<p role="status" style={{padding:12,background:"#fef3c7",borderRadius:8}}>Cadastro fictício UI118. As alterações deste teste não afetam os dados da empresa.</p>}
  {error&&<div className="login-error" role="alert">{error}</div>}{message&&<div className="badge ok" role="status">{message}</div>}
  <div className="bp-panel config-info-panel">
   {loading?<p role="status">Carregando dados da empresa...</p>:version||Object.keys(form).length?<form onSubmit={save}>
    <fieldset disabled={saving||loading||!version} style={{border:0,padding:0,margin:0}}>
     <div className="form-grid" style={{gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:16}}>{companyFields.map(key=><label key={key}>{labels[key]}<input name={key} type={key==="email"?"email":"text"} value={form[key]??""} onChange={e=>setForm(current=>({...current,[key]:e.target.value}))}/></label>)}</div>
    </fieldset>
    <div className="modal-footer" style={{marginTop:24}}><button type="button" className="button-secondary" disabled={saving||loading} onClick={()=>void load()}>Recarregar dados</button><button className="primary" disabled={saving||loading||!version} type="submit">{saving?"Salvando...":"Salvar dados da empresa"}</button></div>
   </form>:<button className="button-secondary" onClick={()=>void load()}>Tentar novamente</button>}
  </div>
 </main></AppShell>;
}
