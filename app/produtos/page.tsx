"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Produto = {
  id:string; codigo:string; nome:string; tipo:string|null; tecido:string|null; publico:string|null;
  manga:string|null; tamanho:string|null; preco:string|null; unidade:string|null; ncm:string|null;
  cfop_padrao:string|null; cst_csosn:string|null; ativo:boolean;
};

const vazio = {
  codigo:"", nome:"", tipo:"", tecido:"", publico:"", manga:"", tamanho:"",
  preco:"", unidade:"UN", ncm:"", cfop_padrao:"", cst_csosn:"", ativo:true
};

export default function ProdutosPage(){
  const [itens,setItens]=useState<Produto[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"novo"|"editar"|"visualizar"|null>(null);
  const [form,setForm]=useState<any>(vazio);
  const [selecionado,setSelecionado]=useState<Produto|null>(null);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  async function carregar(){
    const r=await fetch("/api/produtos",{cache:"no-store"});
    const d=await r.json();
    setItens(d.produtos??[]);
  }

  useEffect(()=>{carregar()},[]);

  const filtrados=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return itens;
    return itens.filter(p=>[p.codigo,p.nome,p.tipo,p.tecido,p.publico,p.manga,p.tamanho]
      .filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[itens,busca]);

  async function novo(){
    setErro("");setSelecionado(null);
    const r=await fetch("/api/produtos?suggest=1",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    setForm({...vazio,codigo:d.codigo??""});
    setModal("novo");
  }

  function editar(p:Produto){
    setSelecionado(p);setErro("");
    setForm({
      codigo:p.codigo??"", nome:p.nome??"", tipo:p.tipo??"", tecido:p.tecido??"",
      publico:p.publico??"", manga:p.manga??"", tamanho:p.tamanho??"", preco:p.preco??"",
      unidade:p.unidade??"UN", ncm:p.ncm??"", cfop_padrao:p.cfop_padrao??"",
      cst_csosn:p.cst_csosn??"", ativo:p.ativo
    });
    setModal("editar");
  }

  async function salvar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");
    const url=modal==="editar"&&selecionado?"/api/produtos/"+selecionado.id:"/api/produtos";
    const r=await fetch(url,{method:modal==="editar"?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível salvar.");setSalvando(false);return}
    setModal(null);setSalvando(false);await carregar();
  }

  async function excluir(p:Produto){
    const r=await fetch("/api/produtos/"+p.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível excluir.");return}
    await carregar();
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Produtos</h1><p className="muted">Tabela de produtos, variações e preços.</p></div>
      <button className="primary" onClick={novo}>+ Novo Produto</button>
    </div>

    <div className="summary-strip">
      <div><span>Total de Produtos</span><strong>{itens.length}</strong></div>
      <div><span>Ativos</span><strong>{itens.filter(p=>p.ativo).length}</strong></div>
      <div><span>Inativos</span><strong>{itens.filter(p=>!p.ativo).length}</strong></div>
      <div><span>Com Preço Cadastrado</span><strong>{itens.filter(p=>p.preco!=null&&Number(p.preco)>0).length}</strong></div>
    </div>

    <div className="toolbar">
      <input className="search" placeholder="Buscar por código, nome, tecido, tamanho..." value={busca} onChange={e=>setBusca(e.target.value)}/>
    
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Código</th><th>Produto</th><th>Tipo</th><th>Tecido</th><th>Público</th>
      <th>Manga</th><th>Tamanho</th><th>Preço</th><th>Unidade</th><th>Situação</th><th>Ações</th>
    </tr></thead><tbody>
      {filtrados.map(p=><tr key={p.id}>
        <td><strong>{p.codigo}</strong></td><td>{p.nome}</td><td>{p.tipo||"-"}</td><td>{p.tecido||"-"}</td>
        <td>{p.publico||"-"}</td><td>{p.manga||"-"}</td><td>{p.tamanho||"-"}</td>
        <td>{p.preco!=null?Number(p.preco).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"-"}</td>
        <td>{p.unidade||"UN"}</td>
        <td><span className={p.ativo?"badge ok":"badge off"}>{p.ativo?"Ativo":"Inativo"}</span></td>
        <td className="actions">
          <ActionsMenu items={[
            {label:"Ver",icon:"view",onClick:()=>{setSelecionado(p);setModal("visualizar")}},
            {label:"Editar",icon:"edit",tone:"primary",onClick:()=>editar(p)},
            {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Excluir produto",confirmMessage:'Deseja realmente excluir o produto "'+p.nome+'"?',onClick:()=>excluir(p)}
          ]}/>
        </td>
      </tr>)}
      {!filtrados.length&&<tr><td colSpan={11} className="empty">Nenhum produto encontrado.</td></tr>}
    </tbody></table></div>

    {(modal==="novo"||modal==="editar")&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal large" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="novo"?"Cadastrar produto":"Editar produto"}</h2><button onClick={()=>setModal(null)}>✕</button></div>
        <form onSubmit={salvar}>
          <h3>Produto</h3>
          <div className="form-grid">
            <label>Código *<input required value={form.codigo} onChange={e=>setForm({...form,codigo:e.target.value.toUpperCase()})}/></label>
            <label className="span2">Nome *<input required value={form.nome} onChange={e=>setForm({...form,nome:e.target.value})}/></label>
            <label>Tipo<input value={form.tipo} onChange={e=>setForm({...form,tipo:e.target.value})} placeholder="Ex.: Camisa, Colete, Bandeira"/></label>
            <label>Tecido<input value={form.tecido} onChange={e=>setForm({...form,tecido:e.target.value})} placeholder="Ex.: Dry Fit Premium"/></label>
            <label>Público
              <select value={form.publico} onChange={e=>setForm({...form,publico:e.target.value})}>
                <option value="">Selecione</option><option>Masculino</option><option>Feminino</option><option>Infantil</option><option>Unissex</option>
              </select>
            </label>
            <label>Manga
              <select value={form.manga} onChange={e=>setForm({...form,manga:e.target.value})}>
                <option value="">Não se aplica</option><option>Curta</option><option>Longa</option><option>Sem manga</option>
              </select>
            </label>
            <label>Tamanho<input value={form.tamanho} onChange={e=>setForm({...form,tamanho:e.target.value.toUpperCase()})} placeholder="Ex.: P, M, G, XG"/></label>
            <label>Preço<input type="number" step="0.01" min="0" value={form.preco} onChange={e=>setForm({...form,preco:e.target.value})}/></label>
            <label>Unidade
              <select value={form.unidade} onChange={e=>setForm({...form,unidade:e.target.value})}>
                <option>UN</option><option>KIT</option><option>PAR</option>
              </select>
            </label>
          </div>

          <h3>Dados fiscais</h3>
          <div className="form-grid">
            <label>NCM<input value={form.ncm} onChange={e=>setForm({...form,ncm:e.target.value})}/></label>
            <label>CFOP padrão<input value={form.cfop_padrao} onChange={e=>setForm({...form,cfop_padrao:e.target.value})}/></label>
            <label>CST / CSOSN<input value={form.cst_csosn} onChange={e=>setForm({...form,cst_csosn:e.target.value})}/></label>
          </div>

          <div className="checks"><label><input type="checkbox" checked={form.ativo} onChange={e=>setForm({...form,ativo:e.target.checked})}/> Ativo</label></div>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>
      </div>
    </div>}

    {modal==="visualizar"&&selecionado&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{selecionado.nome}</h2><button onClick={()=>setModal(null)}>✕</button></div>
        <div className="detail-grid">
          <div><span>Código</span><strong>{selecionado.codigo}</strong></div>
          <div><span>Preço</span><strong>{selecionado.preco!=null?Number(selecionado.preco).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"-"}</strong></div>
          <div><span>Tipo</span><strong>{selecionado.tipo||"-"}</strong></div>
          <div><span>Tecido</span><strong>{selecionado.tecido||"-"}</strong></div>
          <div><span>Público</span><strong>{selecionado.publico||"-"}</strong></div>
          <div><span>Tamanho</span><strong>{selecionado.tamanho||"-"}</strong></div>
        </div>
        <p><strong>Fiscal:</strong> NCM {selecionado.ncm||"-"} · CFOP {selecionado.cfop_padrao||"-"} · CST/CSOSN {selecionado.cst_csosn||"-"}</p>
        <div className="modal-footer"><button onClick={()=>setModal(null)}>Fechar</button></div>
      </div>
    </div>}
  </main></AppShell>
}
