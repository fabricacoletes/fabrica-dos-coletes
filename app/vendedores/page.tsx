"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";
import { formatPhone, formatPhoneInput } from "@/lib/phone";

type Vendedor = {
  id:string; usuario:string; nome:string; telefone:string|null; whatsapp:string|null;
  email:string|null; foto_url:string|null; ativo:boolean;
};

const vazio = {usuario:"",nome:"",telefone:"",whatsapp:"",email:"",senha:"",ativo:true};

export default function VendedoresPage(){
  const [itens,setItens]=useState<Vendedor[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"novo"|"editar"|null>(null);
  const [form,setForm]=useState<any>(vazio);
  const [selecionado,setSelecionado]=useState<Vendedor|null>(null);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [emailEditavel,setEmailEditavel]=useState(false);
  const [senhaEditavel,setSenhaEditavel]=useState(false);

  async function carregar(){
    const r=await fetch("/api/vendedores",{cache:"no-store"});
    const d=await r.json();
    setItens(d.vendedores??[]);
  }
  useEffect(()=>{carregar()},[]);

  const filtrados=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return itens;
    return itens.filter(v=>[v.nome,v.usuario,v.whatsapp,v.email].filter(Boolean).some(x=>String(x).toLowerCase().includes(q)));
  },[itens,busca]);

  function novo(){setForm({...vazio});setEmailEditavel(false);setSenhaEditavel(false);setSelecionado(null);setErro("");setModal("novo")}
  function editar(v:Vendedor){
    setSelecionado(v);setErro("");
    setForm({usuario:v.usuario,nome:v.nome,telefone:formatPhone(v.telefone),whatsapp:formatPhone(v.whatsapp),email:v.email??"",senha:"",ativo:v.ativo});
    setModal("editar");
  }

  async function salvar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");
    const url=modal==="editar"&&selecionado?"/api/vendedores/"+selecionado.id:"/api/vendedores";
    const r=await fetch(url,{method:modal==="editar"?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível salvar.");setSalvando(false);return}
    setModal(null);setSalvando(false);await carregar();
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Vendedores</h1><p className="muted">Usuários com acesso ao sistema.</p></div>
      <button className="primary" onClick={novo} data-ui-action="add">+ Novo Vendedor</button>
    </div>

    <div className="summary-strip">
      <div><span>Total de Vendedores</span><strong>{itens.length}</strong></div>
      <div><span>Ativos</span><strong>{itens.filter(v=>v.ativo).length}</strong></div>
      <div><span>Inativos</span><strong>{itens.filter(v=>!v.ativo).length}</strong></div>
    </div>

    <div className="toolbar"><input className="search" placeholder="Buscar por nome, usuário, WhatsApp ou e-mail..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")} data-ui-action="neutral">Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())} data-ui-action="neutral">Buscar</button>
    </div>
    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Nome</th><th>Usuário</th><th>E-mail</th><th>Situação</th><th>Ações</th>
    </tr></thead><tbody>
      {filtrados.map(v=><tr key={v.id}>
        <td><strong>{v.nome}</strong></td><td>{v.usuario}</td><td>{v.email||"-"}</td>
        <td><span className={v.ativo?"badge ok":"badge off"}>{v.ativo?"Ativo":"Inativo"}</span></td>
        <td className="actions"><ActionsMenu items={[
          {label:"Editar",icon:"edit",tone:"primary",onClick:()=>editar(v)}
        ]}/></td>
      </tr>)}
      {!filtrados.length&&<tr><td colSpan={5} className="empty">Nenhum vendedor encontrado.</td></tr>}
    </tbody></table></div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="novo"?"Cadastrar vendedor":"Editar vendedor"}</h2><button onClick={()=>setModal(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button></div>
        <form onSubmit={salvar} autoComplete="off">
          <div className="form-grid">
            <label className="span2">Nome *<input required value={form.nome} onChange={e=>setForm({...form,nome:e.target.value})}/></label>
            <label>Usuário *<input name="cadastro-vendedor-usuario" autoComplete="off" required value={form.usuario} onChange={e=>setForm({...form,usuario:e.target.value.toLowerCase()})}/></label>
            <label>Telefone<input inputMode="tel" value={form.telefone} onChange={e=>setForm({...form,telefone:formatPhoneInput(e.target.value)})}/></label>
            <label>WhatsApp<input inputMode="tel" value={form.whatsapp} onChange={e=>setForm({...form,whatsapp:formatPhoneInput(e.target.value)})}/></label>
            <label>E-mail<input type="email" name="cadastro-vendedor-email" autoComplete="off" readOnly={modal==="novo"&&!emailEditavel} onFocus={()=>setEmailEditavel(true)} value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label>
            <label className="span2">{modal==="novo"?"Senha *":"Nova senha (opcional)"}
              <input type="password" name="cadastro-vendedor-nova-senha" autoComplete="new-password" readOnly={modal==="novo"&&!senhaEditavel} onFocus={()=>setSenhaEditavel(true)} required={modal==="novo"} value={form.senha} onChange={e=>setForm({...form,senha:e.target.value})}/>
            </label>
          </div>
          <div className="checks"><label><input type="checkbox" checked={form.ativo} onChange={e=>setForm({...form,ativo:e.target.checked})}/> Ativo</label></div>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button type="button" onClick={()=>setModal(null)} data-ui-action="neutral">Cancelar</button><button className="primary" type="submit" disabled={salvando} data-ui-action="neutral">{salvando?"Salvando...":"Salvar"}</button></div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}


