"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";
import { formatPhone, formatPhoneInput } from "@/lib/phone";

type Fornecedor = {
  id:string; nome_razao_social:string; nome_fantasia:string|null; cpf_cnpj:string|null;
  telefone:string|null; whatsapp:string|null; email:string|null; contato:string|null;
  cep:string|null; logradouro:string|null; numero:string|null; complemento:string|null;
  bairro:string|null; cidade:string|null; uf:string|null; tipo:string|null;
  observacoes:string|null; ativo:boolean;
};

const vazio = {
  nome_razao_social:"", nome_fantasia:"", cpf_cnpj:"", telefone:"", whatsapp:"",
  email:"", contato:"", cep:"", logradouro:"", numero:"", complemento:"",
  bairro:"", cidade:"", uf:"BA", tipo:"", observacoes:"", ativo:true
};

export default function FornecedoresPage() {
  const [itens,setItens]=useState<Fornecedor[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"novo"|"editar"|"visualizar"|null>(null);
  const [form,setForm]=useState<any>(vazio);
  const [selecionado,setSelecionado]=useState<Fornecedor|null>(null);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  async function carregar(){
    const r=await fetch("/api/fornecedores",{cache:"no-store"});
    const d=await r.json().catch(()=>null);
    if(!r.ok||!d||!Array.isArray(d.fornecedores)){setErro(d?.erro??"Não foi possível carregar os fornecedores.");return}
    setErro("");setItens(d.fornecedores);
  }
  useEffect(()=>{carregar()},[]);

  const filtrados=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return itens;
    return itens.filter(f=>[f.nome_razao_social,f.nome_fantasia,f.cpf_cnpj,f.whatsapp,f.tipo]
      .filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[itens,busca]);

  function novo(){setForm(vazio);setSelecionado(null);setErro("");setModal("novo")}
  function editar(f:Fornecedor){
    setSelecionado(f);setErro("");
    setForm({
      nome_razao_social:f.nome_razao_social??"",nome_fantasia:f.nome_fantasia??"",
      cpf_cnpj:f.cpf_cnpj??"",telefone:formatPhone(f.telefone),whatsapp:formatPhone(f.whatsapp),
      email:f.email??"",contato:f.contato??"",cep:f.cep??"",logradouro:f.logradouro??"",
      numero:f.numero??"",complemento:f.complemento??"",bairro:f.bairro??"",
      cidade:f.cidade??"",uf:f.uf??"BA",tipo:f.tipo??"",observacoes:f.observacoes??"",ativo:f.ativo
    });
    setModal("editar");
  }

  async function salvar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");
    const url=modal==="editar"&&selecionado?"/api/fornecedores/"+selecionado.id:"/api/fornecedores";
    const r=await fetch(url,{method:modal==="editar"?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível salvar.");setSalvando(false);return}
    setModal(null);setSalvando(false);await carregar();
  }

  async function excluir(f:Fornecedor){
    const r=await fetch("/api/fornecedores/"+f.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível excluir.");return}
    await carregar();
  }

  async function buscarCep(){
    const cep=String(form.cep||"").replace(/\D/g,"");
    if(cep.length!==8)return;
    try{
      const r=await fetch("https://viacep.com.br/ws/"+cep+"/json/");
      const d=await r.json();
      if(!d.erro)setForm((f:any)=>({...f,logradouro:d.logradouro??f.logradouro,bairro:d.bairro??f.bairro,cidade:d.localidade??f.cidade,uf:d.uf??f.uf}));
    }catch{}
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Fornecedores</h1><p className="muted">Cadastro de fornecedores da fábrica.</p></div>
      <button className="primary" onClick={novo}>+ Novo Fornecedor</button>
    </div>

    {erro&&!modal&&<div role="alert" className="login-error">{erro}</div>}
    <div className="summary-strip">
      <div><span>Total de Fornecedores</span><strong>{itens.length}</strong></div>
      <div><span>Ativos</span><strong>{itens.filter(f=>f.ativo).length}</strong></div>
      <div><span>Inativos</span><strong>{itens.filter(f=>!f.ativo).length}</strong></div>
    </div>

    <div className="toolbar"><input className="search" placeholder="Buscar fornecedor..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Nome / Razão social</th><th>Fantasia</th><th>Documento</th><th>WhatsApp</th><th>Tipo</th><th>Situação</th><th>Ações</th>
    </tr></thead><tbody>
      {filtrados.map(f=><tr key={f.id}>
        <td><strong>{f.nome_razao_social}</strong></td><td>{f.nome_fantasia||"-"}</td><td>{f.cpf_cnpj||"-"}</td>
        <td>{formatPhone(f.whatsapp)||"-"}</td><td>{f.tipo||"-"}</td>
        <td><span className={f.ativo?"badge ok":"badge off"}>{f.ativo?"Ativo":"Inativo"}</span></td>
        <td className="actions">
          <ActionsMenu items={[
            {label:"Ver",icon:"view",onClick:()=>{setSelecionado(f);setModal("visualizar")}},
            {label:"Editar",icon:"edit",tone:"primary",onClick:()=>editar(f)},
            {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Excluir fornecedor",confirmMessage:'Deseja realmente excluir o fornecedor "'+f.nome_razao_social+'"?',onClick:()=>excluir(f)}
          ]}/>
        </td>
      </tr>)}
      {!filtrados.length&&<tr><td colSpan={7} className="empty">Nenhum fornecedor encontrado.</td></tr>}
    </tbody></table></div>

    {(modal==="novo"||modal==="editar")&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal large" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="novo"?"Cadastrar fornecedor":"Editar fornecedor"}</h2><button onClick={()=>setModal(null)}>✕</button></div>
        <form onSubmit={salvar}>
          <div className="form-grid">
            <label className="span2">Nome / Razão social *<input required value={form.nome_razao_social} onChange={e=>setForm({...form,nome_razao_social:e.target.value})}/></label>
            <label>Nome fantasia<input value={form.nome_fantasia} onChange={e=>setForm({...form,nome_fantasia:e.target.value})}/></label>
            <label>CPF / CNPJ<input value={form.cpf_cnpj} onChange={e=>setForm({...form,cpf_cnpj:e.target.value})}/></label>
            <label>Telefone<input inputMode="tel" value={form.telefone} onChange={e=>setForm({...form,telefone:formatPhoneInput(e.target.value)})}/></label>
            <label>Celular / WhatsApp<input inputMode="tel" value={form.whatsapp} onChange={e=>setForm({...form,whatsapp:formatPhoneInput(e.target.value)})}/></label>
            <label>E-mail<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label>
            <label>Contato responsável<input value={form.contato} onChange={e=>setForm({...form,contato:e.target.value})}/></label>
            <label>Tipo de fornecedor
              <select value={form.tipo} onChange={e=>setForm({...form,tipo:e.target.value})}>
                <option value="">Selecione</option><option>Tecidos</option><option>Aviamentos</option><option>Impressão</option><option>Embalagens</option><option>Serviços</option><option>Outros</option>
              </select>
            </label>
          </div>
          <h3>Endereço</h3>
          <div className="form-grid">
            <label>CEP<input value={form.cep} onBlur={buscarCep} onChange={e=>setForm({...form,cep:e.target.value})}/></label>
            <label className="span2">Logradouro<input value={form.logradouro} onChange={e=>setForm({...form,logradouro:e.target.value})}/></label>
            <label>Número<input value={form.numero} onChange={e=>setForm({...form,numero:e.target.value})}/></label>
            <label>Complemento<input value={form.complemento} onChange={e=>setForm({...form,complemento:e.target.value})}/></label>
            <label>Bairro<input value={form.bairro} onChange={e=>setForm({...form,bairro:e.target.value})}/></label>
            <label>Cidade<input value={form.cidade} onChange={e=>setForm({...form,cidade:e.target.value})}/></label>
            <label>UF<input maxLength={2} value={form.uf} onChange={e=>setForm({...form,uf:e.target.value.toUpperCase()})}/></label>
          </div>
          <h3>Observações</h3>
          <textarea rows={4} value={form.observacoes} onChange={e=>setForm({...form,observacoes:e.target.value})}/>
          <div className="checks"><label><input type="checkbox" checked={form.ativo} onChange={e=>setForm({...form,ativo:e.target.checked})}/> Ativo</label></div>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button type="button" onClick={()=>setModal(null)}>Cancelar</button><button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar"}</button></div>
        </form>
      </div>
    </div>}

    {modal==="visualizar"&&selecionado&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{selecionado.nome_razao_social}</h2><button onClick={()=>setModal(null)}>✕</button></div>
        <div className="detail-grid">
          <div><span>Fantasia</span><strong>{selecionado.nome_fantasia||"-"}</strong></div>
          <div><span>Documento</span><strong>{selecionado.cpf_cnpj||"-"}</strong></div>
          <div><span>WhatsApp</span><strong>{formatPhone(selecionado.whatsapp)||"-"}</strong></div>
          <div><span>Tipo</span><strong>{selecionado.tipo||"-"}</strong></div>
        </div>
        <p><strong>Endereço:</strong> {[selecionado.logradouro,selecionado.numero,selecionado.bairro,selecionado.cidade,selecionado.uf].filter(Boolean).join(", ")||"-"}</p>
        <p><strong>Observações:</strong> {selecionado.observacoes||"-"}</p>
        <div className="modal-footer"><button onClick={()=>setModal(null)}>Fechar</button></div>
      </div>
    </div>}
  </main></AppShell>
}
