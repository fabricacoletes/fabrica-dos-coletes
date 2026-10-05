"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Produto = {
  id:string;
  codigo:string;
  nome:string;
  tamanho:string|null;
  preco:string|null;
  unidade:string|null;
  ativo:boolean;
};

const TAMANHOS=[
  "INFANTIL",
  "TAM. P AO GG",
  "TAM. XG",
  "TAM. XGG"
];

const vazio={
  codigo:"",
  nome:"",
  tamanho:"",
  preco:"",
  unidade:"UN",
  ativo:true
};

function unidadeLabel(unidade:string|null){
  return String(unidade||"UN").toUpperCase()==="M²"?"m²":"und";
}

function moedaBRL(valor:string|number|null|undefined){
  if(valor==null||valor==="") return "";
  const n=Number(valor);
  if(!Number.isFinite(n)) return "";
  return n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

function formatarCampoMoeda(valor:string){
  const digitos=valor.replace(/\D/g,"");
  if(!digitos) return "";
  const n=Number(digitos)/100;
  return n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

function moedaParaNumero(valor:string){
  if(!valor) return "";
  const limpo=valor.replace(/[^0-9,]/g,"").replace(/\./g,"").replace(",",".");
  const n=Number(limpo);
  return Number.isFinite(n)?n:"";
}

export default function ProdutosPage(){
  const [itens,setItens]=useState<Produto[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"novo"|"editar"|null>(null);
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
    return itens.filter(p=>[
      p.codigo,p.nome,p.tamanho,unidadeLabel(p.unidade),p.ativo?"ativo":"inativo"
    ].filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[itens,busca]);

  async function novo(){
    setErro("");
    setSelecionado(null);
    const r=await fetch("/api/produtos?suggest=1",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    setForm({...vazio,codigo:d.codigo??""});
    setModal("novo");
  }

  function editar(p:Produto){
    setSelecionado(p);
    setErro("");
    setForm({
      codigo:p.codigo??"",
      nome:p.nome??"",
      tamanho:p.tamanho&&TAMANHOS.includes(p.tamanho)?p.tamanho:"",
      preco:moedaBRL(p.preco),
      unidade:String(p.unidade||"UN").toUpperCase()==="M²"?"M²":"UN",
      ativo:p.ativo
    });
    setModal("editar");
  }

  async function salvar(e:FormEvent){
    e.preventDefault();
    setSalvando(true);
    setErro("");

    const payload={
      ...form,
      preco:moedaParaNumero(form.preco),
      tipo:null,
      tecido:null,
      publico:null,
      manga:null,
      ncm:null,
      cfop_padrao:null,
      cst_csosn:null
    };

    const url=modal==="editar"&&selecionado?"/api/produtos/"+selecionado.id:"/api/produtos";
    const r=await fetch(url,{
      method:modal==="editar"?"PUT":"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(payload)
    });
    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      setErro(d.erro??"Não foi possível salvar.");
      setSalvando(false);
      return;
    }

    setModal(null);
    setSalvando(false);
    await carregar();
  }

  async function excluir(p:Produto){
    const r=await fetch("/api/produtos/"+p.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      alert(d.erro??"Não foi possível excluir.");
      return;
    }
    await carregar();
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Produtos</h1>
        <p className="muted">Cadastro de produtos, tamanhos, unidades e valores.</p>
      </div>
      <button className="primary" onClick={novo}>+ Novo Produto</button>
    </div>

    <div className="summary-strip">
      <div><span>Total de Produtos</span><strong>{itens.length}</strong></div>
      <div><span>Ativos</span><strong>{itens.filter(p=>p.ativo).length}</strong></div>
      <div><span>Inativos</span><strong>{itens.filter(p=>!p.ativo).length}</strong></div>
      <div><span>Com Valor Cadastrado</span><strong>{itens.filter(p=>p.preco!=null&&Number(p.preco)>0).length}</strong></div>
    </div>

    <div className="toolbar">
      <input
        className="search"
        placeholder="Buscar por código, produto ou tamanho..."
        value={busca}
        onChange={e=>setBusca(e.target.value)}
      />
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table">
      <table className="data-table">
        <thead><tr>
          <th>Código</th>
          <th>Produto</th>
          <th>Tamanho</th>
          <th>Unidade</th>
          <th>Situação</th>
          <th>Valor</th>
          <th>Ações</th>
        </tr></thead>
        <tbody>
          {filtrados.map(p=><tr key={p.id}>
            <td><strong>{p.codigo}</strong></td>
            <td>{p.nome}</td>
            <td><span className="product-size-pill">{p.tamanho||"-"}</span></td>
            <td>{unidadeLabel(p.unidade)}</td>
            <td><span className={p.ativo?"badge ok":"badge off"}>{p.ativo?"Ativo":"Inativo"}</span></td>
            <td>{p.preco!=null?Number(p.preco).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"-"}</td>
            <td className="actions">
              <ActionsMenu items={[
                {label:"Editar",icon:"edit",tone:"primary",onClick:()=>editar(p)},
                {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Excluir produto",confirmMessage:'Deseja realmente excluir o produto "'+p.nome+'"?',onClick:()=>excluir(p)}
              ]}/>
            </td>
          </tr>)}
          {!filtrados.length&&<tr><td colSpan={7} className="empty">Nenhum produto encontrado.</td></tr>}
        </tbody>
      </table>
    </div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <h2>{modal==="novo"?"Cadastrar produto":"Editar produto"}</h2>
          <button onClick={()=>setModal(null)}>✕</button>
        </div>

        <form onSubmit={salvar}>
          <div className="form-grid">
            <label>
              Código *
              <input
                required
                value={form.codigo}
                onChange={e=>setForm({...form,codigo:e.target.value.toUpperCase()})}
              />
            </label>

            <label className="span2">
              Produto *
              <input
                required
                value={form.nome}
                onChange={e=>setForm({...form,nome:e.target.value})}
              />
            </label>

            <label className="span2">
              Tamanho
              <div className="product-size-options">
                {TAMANHOS.map(tamanho=><button
                  key={tamanho}
                  type="button"
                  className={form.tamanho===tamanho?"active":""}
                  onClick={()=>setForm({...form,tamanho:form.tamanho===tamanho?"":tamanho})}
                >{tamanho}</button>)}
              </div>
            </label>

            <label>
              Unidade
              <select value={form.unidade} onChange={e=>setForm({...form,unidade:e.target.value})}>
                <option value="UN">und</option>
                <option value="M²">m²</option>
              </select>
            </label>

            <label>
              Valor
              <input
                type="text"
                inputMode="numeric"
                placeholder="R$ 0,00"
                value={form.preco}
                onChange={e=>setForm({...form,preco:formatarCampoMoeda(e.target.value)})}
              />
            </label>
          </div>

          {modal==="editar"?<div className="product-status-control">
            <div>
              <strong>Situação do produto</strong>
              <span>{form.ativo?"Ativo":"Inativo"}</span>
            </div>
            <button
              type="button"
              className={form.ativo?"button-secondary danger-link":"primary"}
              onClick={()=>setForm({...form,ativo:!form.ativo})}
            >
              {form.ativo?"Desativar produto":"Ativar produto"}
            </button>
          </div>:null}

          {erro&&<div className="login-error">{erro}</div>}

          <div className="modal-footer">
            <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>
              {salvando?"Salvando...":"Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>}
  </main></AppShell>;
}
