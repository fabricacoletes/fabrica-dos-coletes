"use client";

import { FormEvent, useEffect, useState } from "react";

type Pendente = {
  id:string; numero:number; valor_total:string|number; parcelas_cartao:number|null;
  data_fechamento:string|null; cliente_nome:string|null; repassado:string|number;
  saldo_repasse:string|number;
};
type Repasse = {
  id:string; processo_id:string|null; valor:string|number; data_repasse:string;
  observacao:string|null; processo_numero:number|null; cliente_nome:string|null;
  registrado_por_nome:string|null;
};

export default function CartaoPage(){
  const [pendentes,setPendentes]=useState<Pendente[]>([]);
  const [repasses,setRepasses]=useState<Repasse[]>([]);
  const [modal,setModal]=useState(false);
  const [form,setForm]=useState<any>({processo_id:"",valor:"",data_repasse:"",observacao:""});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  async function carregar(){
    const r=await fetch("/api/financeiro/cartao",{cache:"no-store"});
    const d=await r.json();
    setPendentes(d.pendentes??[]);
    setRepasses(d.repasses??[]);
  }

  useEffect(()=>{carregar()},[]);

  function abrir(p?:Pendente){
    const hoje=new Date().toISOString().slice(0,10);
    setErro("");
    setForm({
      processo_id:p?.id??"",
      valor:p?String(Number(p.saldo_repasse||0)):"",
      data_repasse:hoje,
      observacao:""
    });
    setModal(true);
  }

  function selecionar(id:string){
    const p=pendentes.find(x=>x.id===id);
    setForm((f:any)=>({
      ...f,
      processo_id:id,
      valor:p?String(Number(p.saldo_repasse||0)):f.valor
    }));
  }

  async function salvar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");

    const r=await fetch("/api/financeiro/cartao",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(form)
    });
    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      setErro(d.erro??"Não foi possível registrar o repasse.");
      setSalvando(false);
      return;
    }

    setModal(false);setSalvando(false);await carregar();
  }

  const totalPendente=pendentes.reduce((s,p)=>s+Number(p.saldo_repasse||0),0);

  return <main className="content standalone">
    <div className="page-head">
      <div>
        <h1>Recebimentos de cartão</h1>
        <p className="muted">A venda fica paga para o cliente, mas o caixa só recebe quando a operadora repassa.</p>
      </div>
      <button className="primary" onClick={()=>abrir()}>+ Registrar repasse</button>
    </div>

    <div className="cards">
      <div className="card">
        <h3>A receber da operadora</h3>
        <strong>{totalPendente.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
      </div>
      <div className="card">
        <h3>Vendas aguardando repasse</h3>
        <strong>{pendentes.length}</strong>
      </div>
    </div>

    <h2 style={{marginTop:28}}>Aguardando repasse</h2>
    <div className="table-wrap"><table className="data-table"><thead><tr>
      <th>Pedido</th><th>Cliente</th><th>Venda</th><th>Parcelas</th><th>Repassado</th><th>Falta receber</th><th>Ações</th>
    </tr></thead><tbody>
      {pendentes.map(p=><tr key={p.id}>
        <td><strong>#{p.numero}</strong></td>
        <td>{p.cliente_nome||"-"}</td>
        <td>{Number(p.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td>{p.parcelas_cartao?String(p.parcelas_cartao)+"x":"-"}</td>
        <td>{Number(p.repassado||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td><strong>{Number(p.saldo_repasse||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></td>
        <td><button onClick={()=>abrir(p)}>Registrar repasse</button></td>
      </tr>)}
      {!pendentes.length&&<tr><td colSpan={7} className="empty">Nenhuma venda aguardando repasse.</td></tr>}
    </tbody></table></div>

    <h2 style={{marginTop:28}}>Histórico de repasses</h2>
    <div className="table-wrap"><table className="data-table"><thead><tr>
      <th>Data do repasse</th><th>Pedido</th><th>Cliente</th><th>Valor</th><th>Registrado por</th><th>Observação</th>
    </tr></thead><tbody>
      {repasses.map(r=><tr key={r.id}>
        <td>{new Date(r.data_repasse+"T12:00:00").toLocaleDateString("pt-BR")}</td>
        <td>{r.processo_numero?"#"+r.processo_numero:"-"}</td>
        <td>{r.cliente_nome||"-"}</td>
        <td><strong>{Number(r.valor||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></td>
        <td>{r.registrado_por_nome||"-"}</td>
        <td>{r.observacao||"-"}</td>
      </tr>)}
      {!repasses.length&&<tr><td colSpan={6} className="empty">Nenhum repasse registrado.</td></tr>}
    </tbody></table></div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(false)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Registrar repasse do cartão</h2><button onClick={()=>setModal(false)}>✕</button></div>
        <form onSubmit={salvar}>
          <div className="form-grid">
            <label className="span2">Venda *
              <select required value={form.processo_id} onChange={e=>selecionar(e.target.value)}>
                <option value="">Selecione</option>
                {pendentes.map(p=><option key={p.id} value={p.id}>#{p.numero} — {p.cliente_nome||"Cliente"} — saldo {Number(p.saldo_repasse||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</option>)}
              </select>
            </label>
            <label>Valor recebido *<input required type="number" min="0.01" step="0.01" value={form.valor} onChange={e=>setForm({...form,valor:e.target.value})}/></label>
            <label>Data do repasse *<input required type="date" value={form.data_repasse} onChange={e=>setForm({...form,data_repasse:e.target.value})}/></label>
          </div>
          <h3>Observação</h3>
          <textarea rows={3} value={form.observacao} onChange={e=>setForm({...form,observacao:e.target.value})}/>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={()=>setModal(false)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Registrar repasse"}</button>
          </div>
        </form>
      </div>
    </div>}
  </main>
}
