"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {formatarDataCalendario} from "@/lib/data-calendario";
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
  const [usuarioId,setUsuarioId]=useState("");
  const [incerto,setIncerto]=useState(false);
  const tentativa=useRef<any>(null);
  const chave=(uid:string)=>"fdc:financeiro:"+uid+":pagar";

  async function carregar(){
    const r=await fetch("/api/financeiro/pagar",{cache:"no-store"});
    const d=await r.json();
    if(!r.ok)throw new Error(d.erro??"Não foi possível consultar as contas.");
    const lista=d.contas??[];
    setContas(lista);setFornecedores(d.fornecedores??[]);setUsuarioId(d.usuario_id??"");
    if(d.usuario_id&&!tentativa.current){
      try{
        const raw=localStorage.getItem(chave(d.usuario_id));
        if(raw){
          const p=JSON.parse(raw);
          if(p.usuario_id===d.usuario_id&&p.tipo==="PAGAR"){
            tentativa.current=p;setPagamento(p.payload);setSelecionada(lista.find((c:Conta)=>c.id===p.conta.id)??p.conta);
            setIncerto(true);setErro("Há uma solicitação de pagamento sem confirmação. Verifique o registro antes de criar outra baixa.");setModal("pagamento");
          }
        }
      }catch{localStorage.removeItem(chave(d.usuario_id));}
    }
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
    setSelecionada(null);setErro("");setForm(vazio);setModal("nova");
  }

  function editar(c:Conta){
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
    setSelecionada(c);setErro("");setIncerto(false);tentativa.current=null;
    setPagamento({valor:String(Number(c.saldo||0)),observacao:"",solicitacao_id:crypto.randomUUID()});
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
    e.preventDefault();if(!selecionada||!usuarioId||salvando)return;
    setSalvando(true);setErro("");
    const persistida=tentativa.current??{usuario_id:usuarioId,tipo:"PAGAR",conta:{id:selecionada.id,descricao:selecionada.descricao,saldo:selecionada.saldo,valor:selecionada.valor,valor_pago:selecionada.valor_pago,status:selecionada.status},payload:{...pagamento}};
    tentativa.current=persistida;localStorage.setItem(chave(usuarioId),JSON.stringify(persistida));
    try{
      const r=await fetch("/api/financeiro/pagar/"+persistida.conta.id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(persistida.payload)});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){
        if(r.status>=500||d.resultado_incerto){setIncerto(true);setErro(d.erro??"Resultado incerto. Use Verificar registro.");}
        else{localStorage.removeItem(chave(usuarioId));tentativa.current=null;setIncerto(false);setErro(d.erro??"Não foi possível registrar o pagamento.");}
        return;
      }
      localStorage.removeItem(chave(usuarioId));tentativa.current=null;setIncerto(false);setModal(null);await carregar();
    }catch{setIncerto(true);setErro("Não foi possível confirmar o resultado. A solicitação foi preservada; use Verificar registro.")}
    finally{setSalvando(false)}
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

    {incerto&&tentativa.current&&modal!=="pagamento"&&<div role="alert" className="login-error">Há uma solicitação de pagamento sem confirmação. <button type="button" onClick={()=>setModal("pagamento")}>Recuperar solicitação</button></div>}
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
        <td>{formatarDataCalendario(c.vencimento)??"-"}</td>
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

    {(modal==="nova"||modal==="editar")&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="nova"?"Nova conta a pagar":"Editar conta"}</h2><button onClick={()=>setModal(null)}>✕</button></div>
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
            <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>
      </div>
    </div>}

    {modal==="pagamento"&&selecionada&&<div className="modal-backdrop" onMouseDown={()=>!salvando&&setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Registrar Pagamento</h2><button onClick={()=>!salvando&&setModal(null)}>✕</button></div>
        <form onSubmit={pagar}>
          <p><strong>{selecionada.descricao}</strong> · saldo {Number(selecionada.saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
          <fieldset disabled={salvando||incerto} style={{border:0,padding:0,margin:0}}><label>Valor pago *<input required type="number" min="0.01" step="0.01" value={pagamento.valor} onChange={e=>setPagamento({...pagamento,valor:e.target.value})}/></label>
          <h3>Observação</h3>
          <textarea rows={3} value={pagamento.observacao} onChange={e=>setPagamento({...pagamento,observacao:e.target.value})}/></fieldset>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={()=>!salvando&&setModal(null)}>Fechar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":incerto?"Verificar registro":"Confirmar pagamento"}</button>
          </div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}
