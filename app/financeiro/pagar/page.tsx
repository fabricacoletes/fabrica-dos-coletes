"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Conta = {
  id:string; descricao:string; valor:string|number; valor_pago:string|number;
  saldo:string|number; vencimento:string|null; status:string|null;
  observacoes:string|null; criado_em:string; fornecedor_id:string|null;
  fornecedor_nome:string|null;
};
type Fornecedor = {id:string;nome_razao_social:string};

const vazio={fornecedor_id:"",descricao:"",valor:"",vencimento:"",observacoes:""};

export default function ContasPagarPage(){
  const [contas,setContas]=useState<Conta[]>([]);
  const [fornecedores,setFornecedores]=useState<Fornecedor[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"nova"|"editar"|"pagamento"|null>(null);
  const [selecionada,setSelecionada]=useState<Conta|null>(null);
  const [form,setForm]=useState<any>(vazio);
  const [pagamento,setPagamento]=useState<any>({valor:"",observacao:""});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const pagamentoEmCurso=useRef(false);
  const tentativasPendentes=useRef(new Map<string,{valor:string;observacao:string;solicitacao_id:string}>());
  const [pagamentoIncerto,setPagamentoIncerto]=useState(false);
  const montada=useRef(true);
  useEffect(()=>{montada.current=true;return()=>{montada.current=false}},[]);
  function fecharModal(){if(!pagamentoEmCurso.current)setModal(null)}

  async function carregar(){
    const r=await fetch("/api/financeiro/pagar",{cache:"no-store"});
    const d=await r.json();
    setContas(d.contas??[]);
    setFornecedores(d.fornecedores??[]);
  }
  useEffect(()=>{carregar()},[]);

  const filtradas=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return contas;
    return contas.filter(c=>[c.descricao,c.fornecedor_nome,c.status]
      .filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[contas,busca]);

  const totais=useMemo(()=>{
    let total=0,pago=0,saldo=0;
    for(const c of contas){
      total+=Number(c.valor||0);
      pago+=Number(c.valor_pago||0);
      saldo+=Number(c.saldo||0);
    }
    return {total,pago,saldo};
  },[contas]);

  function nova(){
    if(pagamentoEmCurso.current)return;
    setSelecionada(null);setErro("");setForm(vazio);setModal("nova");
  }

  function editar(c:Conta){
    if(pagamentoEmCurso.current)return;
    setSelecionada(c);setErro("");
    setForm({
      fornecedor_id:c.fornecedor_id??"",
      descricao:c.descricao??"",
      valor:String(c.valor??""),
      vencimento:c.vencimento??"",
      observacoes:c.observacoes??"",
    });
    setModal("editar");
  }

  function abrirPagamento(c:Conta){
    if(pagamentoEmCurso.current)return;
    const pendente=tentativasPendentes.current.get(c.id);
    setSelecionada(c);setPagamentoIncerto(!!pendente);
    setErro(pendente?"Há uma confirmação pendente nesta conta. Repita a confirmação com os mesmos dados para conferir o lançamento.":"");
    setPagamento(pendente?{...pendente}:{valor:String(Number(c.saldo||0)),observacao:"",solicitacao_id:crypto.randomUUID()});
    setModal("pagamento");
  }

  async function salvar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");

    const url=modal==="editar"&&selecionada?"/api/financeiro/pagar/"+selecionada.id:"/api/financeiro/pagar";
    const r=await fetch(url,{
      method:modal==="editar"?"PUT":"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(form)
    });
    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      setErro(d.erro??"Não foi possível salvar.");
      setSalvando(false);
      return;
    }

    setModal(null);setSalvando(false);await carregar();
  }

  async function pagar(e:FormEvent){
    e.preventDefault();if(!selecionada||salvando||pagamentoEmCurso.current)return;
    pagamentoEmCurso.current=true;
    const contaId=selecionada.id;
    tentativasPendentes.current.set(contaId,{...pagamento});
    setSalvando(true);setErro("");
    try{
      const r=await fetch("/api/financeiro/pagar/"+selecionada.id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(pagamento)});
      const d=await r.json().catch(()=>({}));
      if(!montada.current)return;
      if(!r.ok||d.ok!==true){setPagamentoIncerto(true);setErro(d.erro??"Resposta incerta. Confira os dados e repita a confirmação neste modal.");return;}
      tentativasPendentes.current.delete(contaId);setPagamentoIncerto(false);
      setModal(null);await carregar();
    }catch{if(montada.current){setPagamentoIncerto(true);setErro("Resposta incerta. Mantenha os dados e repita a confirmação neste modal para conferir o lançamento.");}}
    finally{pagamentoEmCurso.current=false;if(montada.current)setSalvando(false);}
  }

  async function excluir(c:Conta){
    const r=await fetch("/api/financeiro/pagar/"+c.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      alert(d.erro??"Não foi possível excluir.");
      return;
    }

    await carregar();
  }

  function statusBadge(c:Conta){
    const s=(c.status||"PENDENTE").toUpperCase();
    return <span className={s==="PAGO"?"badge ok":s==="PARCIAL"?"badge partial":"badge off"}>
      {s==="PAGO"?"Pago":s==="PARCIAL"?"Parcial":"Pendente"}
    </span>;
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Contas a pagar</h1><p className="muted">Controle de despesas, fornecedores e pagamentos parciais.</p></div>
      <button className="primary" onClick={nova}>+ Nova Conta</button>
    </div>

    <div className="summary-strip">
      <div><span>Total</span><strong>{totais.total.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Pago</span><strong>{totais.pago.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Em aberto</span><strong>{totais.saldo.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
    </div>

    <div className="toolbar" style={{marginTop:24}}>
      <input className="search" placeholder="Buscar por descrição, fornecedor ou status..." value={busca} onChange={e=>setBusca(e.target.value)}/>
    
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Fornecedor</th><th>Descrição</th><th>Valor</th><th>Pago</th><th>Saldo</th>
      <th>Vencimento</th><th>Status</th><th>Ações</th>
    </tr></thead><tbody>
      {filtradas.map(c=><tr key={c.id}>
        <td>{c.fornecedor_nome||"-"}</td>
        <td><strong>{c.descricao}</strong></td>
        <td>{Number(c.valor||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td>{Number(c.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td><strong>{Number(c.saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></td>
        <td>{c.vencimento?new Date(c.vencimento+"T12:00:00").toLocaleDateString("pt-BR"):"-"}</td>
        <td>{statusBadge(c)}</td>
        <td className="actions">
          <ActionsMenu items={[
            ...(Number(c.saldo||0)>0?[{label:"Registrar Pagamento",icon:"payment" as const,onClick:()=>abrirPagamento(c)}]:[]),
            {label:"Editar",icon:"edit",tone:"primary",onClick:()=>editar(c)},
            {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Excluir conta",confirmMessage:'Deseja realmente excluir a conta "'+c.descricao+'"?',onClick:()=>excluir(c)}
          ]}/>
        </td>
      </tr>)}
      {!filtradas.length&&<tr><td colSpan={8} className="empty">Nenhuma conta encontrada.</td></tr>}
    </tbody></table></div>

    {(modal==="nova"||modal==="editar")&&<div className="modal-backdrop" onMouseDown={fecharModal}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="nova"?"Nova conta a pagar":"Editar conta"}</h2><button onClick={fecharModal}>✕</button></div>
        <form onSubmit={salvar}>
          <div className="form-grid">
            <label className="span2">Fornecedor
              <select value={form.fornecedor_id} onChange={e=>setForm({...form,fornecedor_id:e.target.value})}>
                <option value="">Sem fornecedor</option>
                {fornecedores.map(f=><option key={f.id} value={f.id}>{f.nome_razao_social}</option>)}
              </select>
            </label>
            <label className="span2">Descrição *<input required value={form.descricao} onChange={e=>setForm({...form,descricao:e.target.value})}/></label>
            <label>Valor *<input required type="number" min="0.01" step="0.01" value={form.valor} onChange={e=>setForm({...form,valor:e.target.value})}/></label>
            <label>Vencimento<input type="date" value={form.vencimento} onChange={e=>setForm({...form,vencimento:e.target.value})}/></label>
          </div>
          <h3>Observações</h3>
          <textarea rows={3} value={form.observacoes} onChange={e=>setForm({...form,observacoes:e.target.value})}/>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={fecharModal}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>
      </div>
    </div>}

    {modal==="pagamento"&&selecionada&&<div className="modal-backdrop" onMouseDown={fecharModal}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Registrar Pagamento</h2><button disabled={salvando} onClick={fecharModal}>✕</button></div>
        <form onSubmit={pagar}>
          <p><strong>{selecionada.descricao}</strong> · saldo {Number(selecionada.saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
          <label>Valor pago *<input disabled={salvando||pagamentoIncerto} required type="number" min="0.01" step="0.01" value={pagamento.valor} onChange={e=>setPagamento({...pagamento,valor:e.target.value})}/></label>
          <h3>Observação</h3>
          <textarea disabled={salvando||pagamentoIncerto} rows={3} value={pagamento.observacao} onChange={e=>setPagamento({...pagamento,observacao:e.target.value})}/>
          {salvando&&<p role="status">Aguarde a confirmação do lançamento antes de fechar ou alterar os dados.</p>}
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" disabled={salvando} onClick={fecharModal}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Confirmar pagamento"}</button>
          </div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}

