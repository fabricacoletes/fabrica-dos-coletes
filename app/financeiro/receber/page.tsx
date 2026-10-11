"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {readManualAccountDraft,saveManualAccountDraft,clearManualAccountDraft,discardRejectedManualAccountDraft} from "@/lib/manual-account-recovery";
import {readManualPaymentDraft,saveManualPaymentDraft,clearManualPaymentDraft} from "@/lib/manual-payment-recovery";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Conta = {
  origem:"VENDA"|"MANUAL"; id:string; processo_numero:number|null; cliente_nome:string|null;
  valor:string|number; valor_pago:string|number; saldo:string|number; vencimento:string|null;
  status:string|null; criado_em:string|null; observacoes:string|null;
};
type Cliente = {id:string;nome:string};

const vazio={cliente_id:"",cliente_nome_manual:"",descricao:"",valor:"",vencimento:"",observacoes:""};

export default function ContasReceberPage(){
  const [contas,setContas]=useState<Conta[]>([]);
  const [clientes,setClientes]=useState<Cliente[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"nova"|"pagamento"|null>(null);
  const [selecionada,setSelecionada]=useState<Conta|null>(null);
  const [form,setForm]=useState<any>(vazio);
  const [pagamento,setPagamento]=useState<any>({valor:"",observacao:""});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const pagamentoEmCurso=useRef(false);
  const cadastroEmCurso=useRef(false);
  const cadastroPendente=useRef<any>(null);
  const [cadastroIncerto,setCadastroIncerto]=useState(false);
  const [cadastroDisponivel,setCadastroDisponivel]=useState(false);
  const [usuarioId,setUsuarioId]=useState("");
  const [erroLista,setErroLista]=useState("");
  const [recuperacaoDisponivel,setRecuperacaoDisponivel]=useState(false);
  const tentativasPendentes=useRef(new Map<string,{valor:string;observacao:string;solicitacao_id:string}>());
  const [pagamentoIncerto,setPagamentoIncerto]=useState(false);
  const montada=useRef(true);
  useEffect(()=>{montada.current=true;return()=>{montada.current=false}},[]);
  function fecharModal(){if(!pagamentoEmCurso.current&&!cadastroEmCurso.current)setModal(null)}

  async function carregar(){
    const r=await fetch("/api/financeiro/receber",{cache:"no-store"});
    const d=await r.json();
    if(!r.ok||typeof d.usuarioId!=="string")throw Error(d.erro??"Não foi possível carregar as contas.");
    const pendentes=new Map<string,{valor:string;observacao:string;solicitacao_id:string}>();
    try{
      for(const c of d.contas??[]){
        if(c.origem!=="MANUAL")continue;
        const draft=readManualPaymentDraft(sessionStorage,d.usuarioId,"receber",c.id);
        if(draft)pendentes.set(c.id,draft);
      }
      tentativasPendentes.current=pendentes;setRecuperacaoDisponivel(true);setErroLista("");
    }catch{setRecuperacaoDisponivel(false);setErroLista("Não foi possível recuperar as confirmações pendentes. Confira a conta antes de enviar outro lançamento.");}
    try{cadastroPendente.current=readManualAccountDraft(sessionStorage,d.usuarioId,"receber");setCadastroDisponivel(true)}
    catch{setCadastroDisponivel(false);setErroLista("Não foi possível recuperar o cadastro pendente. Confira as contas antes de cadastrar novamente.");}
    setUsuarioId(d.usuarioId);
    setContas(d.contas??[]);
    setClientes(d.clientes??[]);
  }
  useEffect(()=>{carregar().catch(()=>{setRecuperacaoDisponivel(false);setErroLista("Não foi possível carregar as contas. Recarregue a página para tentar novamente.")})},[]);

  const filtradas=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return contas;
    return contas.filter(c=>[c.processo_numero,c.cliente_nome,c.status,c.origem]
      .filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[contas,busca]);

  const totais=useMemo(()=>{
    let total=0,pago=0,saldo=0;
    for(const c of contas){
      total+=Number(c.valor||0);pago+=Number(c.valor_pago||0);saldo+=Number(c.saldo||0);
    }
    return {total,pago,saldo};
  },[contas]);

  function abrirNova(){if(!cadastroDisponivel){setErroLista("Recuperação de cadastro indisponível. Recarregue a página.");return;}if(pagamentoEmCurso.current||cadastroEmCurso.current)return;setErro(cadastroPendente.current?"Há um cadastro pendente. Repita com os mesmos dados para conferir a criação.":"");setCadastroIncerto(!!cadastroPendente.current);setForm(cadastroPendente.current?{...cadastroPendente.current}:vazio);setModal("nova")}
  function abrirPagamento(c:Conta){
    if(pagamentoEmCurso.current||cadastroEmCurso.current)return;
    if(c.origem!=="MANUAL")return;
    if(!recuperacaoDisponivel){setErroLista("Recuperação indisponível. Recarregue a página antes de registrar um lançamento.");return;}
    const pendente=tentativasPendentes.current.get(c.id);
    setSelecionada(c);setPagamentoIncerto(!!pendente);
    setErro(pendente?"Há uma confirmação pendente nesta conta. Repita a confirmação com os mesmos dados para conferir o lançamento.":"");
    setPagamento(pendente?{...pendente}:{valor:String(Number(c.saldo||0)),observacao:"",solicitacao_id:crypto.randomUUID()});
    setModal("pagamento");
  }

  async function criar(e:FormEvent){
    e.preventDefault();if(salvando||cadastroEmCurso.current||pagamentoEmCurso.current)return;
    const editando=false;
    const payload=editando?{...form}:cadastroPendente.current??{...form,solicitacao_id:crypto.randomUUID()};
    if(!editando)cadastroPendente.current=payload;
    cadastroEmCurso.current=true;setSalvando(true);setErro("");
    const url="/api/financeiro/receber";
    try{
      if(!editando){try{saveManualAccountDraft(sessionStorage,usuarioId,"receber",payload)}catch{setCadastroIncerto(true);setErro("Não foi possível preservar o cadastro. Nenhum envio foi feito. Confira as contas e recarregue a página.");return;}}
      const r=await fetch(url,{method:editando?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const d=await r.json().catch(()=>({}));
      if(!r.ok||d.ok!==true){
        if(!montada.current)return;
        if(!editando&&r.status===400){discardRejectedManualAccountDraft(sessionStorage,usuarioId,"receber",r.status,payload.solicitacao_id);cadastroPendente.current=null;setCadastroIncerto(false);setErro(d.erro??"Confira os dados da conta.");}
        else{if(!editando)setCadastroIncerto(true);setErro(!editando?"Resposta incerta. Repita a confirmação com os mesmos dados para conferir o cadastro.":d.erro??"Não foi possível alterar a conta.");}
        return;
      }
      if(!editando){clearManualAccountDraft(sessionStorage,usuarioId,"receber",payload.solicitacao_id);cadastroPendente.current=null;}
      if(!montada.current)return;
      setCadastroIncerto(false);setModal(null);
      try{await carregar()}catch{setErroLista("Conta confirmada. Não foi possível atualizar a lista; recarregue a página.");}
    }catch{if(montada.current){if(!editando)setCadastroIncerto(true);setErro(editando?"Resposta incerta. Confira a conta antes de repetir a edição.":"Resposta incerta. Repita a confirmação com os mesmos dados para conferir o cadastro.");}}
    finally{cadastroEmCurso.current=false;if(montada.current)setSalvando(false);}
  }

  async function receber(e:FormEvent){
    e.preventDefault();if(!selecionada||salvando||pagamentoEmCurso.current)return;
    pagamentoEmCurso.current=true;
    const contaId=selecionada.id;
    setSalvando(true);setErro("");
    try{
      try{saveManualPaymentDraft(sessionStorage,usuarioId,"receber",contaId,{...pagamento})}
      catch{setErro("Não foi possível preservar a confirmação. Nenhum novo envio foi feito; confira a conta e recarregue a página.");return;}
      tentativasPendentes.current.set(contaId,{...pagamento});
      const r=await fetch("/api/financeiro/receber/"+selecionada.id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(pagamento)});
      const d=await r.json().catch(()=>({}));
      if(!r.ok||d.ok!==true){if(!montada.current)return;setPagamentoIncerto(true);setErro(d.erro??"Resposta incerta. Confira os dados e repita a confirmação neste modal.");return;}
      clearManualPaymentDraft(sessionStorage,usuarioId,"receber",contaId);
      tentativasPendentes.current.delete(contaId);
      if(!montada.current)return;
      setPagamentoIncerto(false);setModal(null);
      try{await carregar()}catch{setErroLista("Lançamento confirmado. Não foi possível atualizar a lista; recarregue a página.");}
    }catch{if(montada.current){setPagamentoIncerto(true);setErro("Resposta incerta. Mantenha os dados e repita a confirmação neste modal para conferir o lançamento.");}}
    finally{pagamentoEmCurso.current=false;if(montada.current)setSalvando(false);}
  }

  function statusBadge(c:Conta){
    const s=(c.status||"PENDENTE").toUpperCase();
    return <span className={s==="PAGO"?"badge ok":s==="PARCIAL"?"badge partial":"badge off"}>
      {s==="PAGO"?"Pago":s==="PARCIAL"?"Parcial":"Pendente"}
    </span>;
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Contas a receber</h1><p className="muted">Vendas entram automaticamente e também é possível lançar recebimentos manuais.</p></div>
      <button className="primary" onClick={abrirNova}>+ Nova Conta Manual</button>
    </div>

    {erroLista&&<p role="alert" className="error">{erroLista}</p>}
    <div className="summary-strip">
      <div><span>Total</span><strong>{totais.total.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Recebido</span><strong>{totais.pago.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Em aberto</span><strong>{totais.saldo.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
    </div>

    <div className="toolbar" style={{marginTop:24}}>
      <input className="search" placeholder="Buscar por cliente, pedido ou status..." value={busca} onChange={e=>setBusca(e.target.value)}/>
    
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Origem</th><th>Pedido</th><th>Cliente</th><th>Valor</th><th>Recebido</th><th>Saldo</th><th>Vencimento</th><th>Status</th><th>Ações</th>
    </tr></thead><tbody>
      {filtradas.map(c=><tr key={c.origem+"-"+c.id}>
        <td>{c.origem==="VENDA"?"Venda":"Manual"}</td>
        <td>{c.processo_numero?"#"+c.processo_numero:"-"}</td>
        <td>{c.cliente_nome||"-"}</td>
        <td>{Number(c.valor||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td>{Number(c.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td><strong>{Number(c.saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></td>
        <td>{c.vencimento?new Date(c.vencimento+"T12:00:00").toLocaleDateString("pt-BR"):"-"}</td>
        <td>{statusBadge(c)}</td>
        <td className="actions">
          <ActionsMenu items={[
            ...(c.origem==="MANUAL"&&(Number(c.saldo||0)>0||tentativasPendentes.current.has(c.id))?[{label:tentativasPendentes.current.has(c.id)?"Retomar confirmação":"Registrar Recebimento",icon:"payment" as const,onClick:()=>abrirPagamento(c)}]:[]),
            ...(c.origem==="VENDA"?[{label:"Ver Venda",icon:"open" as const,href:"/vendas"}]:[])
          ]}/>
        </td>
      </tr>)}
      {!filtradas.length&&<tr><td colSpan={9} className="empty">Nenhuma conta encontrada.</td></tr>}
    </tbody></table></div>

    {modal==="nova"&&<div className="modal-backdrop" onMouseDown={fecharModal}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Nova conta a receber</h2><button disabled={salvando} onClick={fecharModal}>✕</button></div>
        <form onSubmit={criar}>
          <fieldset disabled={salvando||cadastroIncerto} style={{border:0,padding:0,margin:0,minWidth:0}}><div className="form-grid">
            <label className="span2">Cliente cadastrado
              <select value={form.cliente_id} onChange={e=>setForm({...form,cliente_id:e.target.value,cliente_nome_manual:""})}>
                <option value="">Outro / não cadastrado</option>
                {clientes.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
            {!form.cliente_id?<label>Nome do cliente<input required value={form.cliente_nome_manual} onChange={e=>setForm({...form,cliente_nome_manual:e.target.value})}/></label>:null}
            <label className="span2">Descrição *<input required value={form.descricao} onChange={e=>setForm({...form,descricao:e.target.value})}/></label>
            <label>Valor *<input required type="number" min="0.01" step="0.01" value={form.valor} onChange={e=>setForm({...form,valor:e.target.value})}/></label>
            <label>Vencimento<input type="date" value={form.vencimento} onInput={e=>setForm({...form,vencimento:e.currentTarget.value})} onChange={e=>setForm({...form,vencimento:e.target.value})}/></label>
          </div>
          <h3>Observações</h3><textarea rows={3} value={form.observacoes} onChange={e=>setForm({...form,observacoes:e.target.value})}/>
          </fieldset>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button type="button" disabled={salvando} onClick={fecharModal}>Cancelar</button><button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":cadastroIncerto?"Repetir confirmação":"Salvar"}</button></div>
        </form>
      </div>
    </div>}

    {modal==="pagamento"&&selecionada&&<div className="modal-backdrop" onMouseDown={fecharModal}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Registrar Recebimento</h2><button disabled={salvando} onClick={fecharModal}>✕</button></div>
        <form onSubmit={receber}>
          <p><strong>{selecionada.cliente_nome}</strong> · saldo {Number(selecionada.saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
          <label>Valor recebido *<input disabled={salvando||pagamentoIncerto} required type="number" min="0.01" step="0.01" value={pagamento.valor} onChange={e=>setPagamento({...pagamento,valor:e.target.value})}/></label>
          <h3>Observação</h3><textarea disabled={salvando||pagamentoIncerto} rows={3} value={pagamento.observacao} onChange={e=>setPagamento({...pagamento,observacao:e.target.value})}/>
          {salvando&&<p role="status">Aguarde a confirmação do lançamento antes de fechar ou alterar os dados.</p>}
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button type="button" disabled={salvando} onClick={fecharModal}>Cancelar</button><button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Confirmar"}</button></div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}

