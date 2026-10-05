"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Venda = {
  id:string; numero:number; data_fechamento:string|null; data_prevista_entrega:string|null; data_aprovacao_layout:string|null;
  status:string|null; valor_total:string|number; valor_pago:string|number; status_financeiro:string|null;
  forma_pagamento:string|null; parcelas_cartao:number|null; reposicao:boolean; equipe_empresa:string|null;
  cliente_nome:string|null; cliente_whatsapp:string|null; vendedor_id:string|null; vendedor_nome:string|null; quantidade_pecas:string|number;
};
type Vendedor = { id:string; nome:string; ativo:boolean };

type Pagamento = {
  id:string; forma:string; valor:string|number; parcelas:number|null; comprovante_nome:string|null;
  observacao:string|null; criado_em:string; registrado_por_nome:string|null;
};

function WhatsappContatoIcon(){
  return <svg viewBox="0 0 24 24" aria-hidden="true" style={{width:20,height:20,fill:"none",stroke:"currentColor",strokeWidth:1.8,strokeLinecap:"round",strokeLinejoin:"round"}}>
    <path d="M12 3a9 9 0 0 0-7.7 13.7L3 21l4.5-1.2A9 9 0 1 0 12 3Z"/>
    <path d="M8.8 7.9c-.2-.5-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.2.2 2 3.2 5 4.4 2.5.9 3 .7 3.5.6.5-.1 1.7-.7 2-1.4.2-.6.2-1.2.1-1.3-.1-.2-.3-.2-.6-.4l-1.8-.8c-.3-.1-.5-.2-.8.2-.2.4-.8 1.1-1 1.3-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.8-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.6l.5-.6c.2-.2.2-.4.4-.6.1-.2.1-.4 0-.6l-.8-1.8Z"/>
  </svg>;
}

const statusLabel:Record<string,string>={
  LAYOUT_APROVACAO:"Layout Aprovação",
  PRENSA:"Prensa",
  COSTURA:"Costura",
  MATERIAL_EM_LOJA:"Material em Loja",
  ENTREGUE:"Entregue",
  CANCELADA:"Cancelada",
};

export default function VendasPage(){
  const [vendas,setVendas]=useState<Venda[]>([]);
  const [vendedores,setVendedores]=useState<Vendedor[]>([]);
  const [busca,setBusca]=useState("");
  const [filtroStatus,setFiltroStatus]=useState("");
  const [selecionada,setSelecionada]=useState<Venda|null>(null);
  const [pagamentos,setPagamentos]=useState<Pagamento[]>([]);
  const [modal,setModal]=useState<"pagamento"|"editar"|null>(null);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [form,setForm]=useState<any>({forma:"PIX",valor:"",parcelas:"1",observacao:"",comprovante:null});
  const [editForm,setEditForm]=useState<any>({equipe_empresa:"",vendedor_id:"",status:"LAYOUT_APROVACAO"});

  async function carregar(){
    const [rv,rr]=await Promise.all([
      fetch("/api/vendas",{cache:"no-store"}),
      fetch("/api/vendedores",{cache:"no-store"})
    ]);
    const [dv,dr]=await Promise.all([rv.json(),rr.json()]);
    setVendas(dv.vendas??[]);
    setVendedores((dr.vendedores??[]).filter((v:Vendedor)=>v.ativo!==false));
  }

  useEffect(()=>{carregar()},[]);

  const filtradas=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    return vendas.filter(v=>{
      if(filtroStatus && v.status!==filtroStatus)return false;
      if(!q)return true;
      return [v.numero,v.cliente_nome,v.equipe_empresa,v.vendedor_nome,statusLabel[v.status||""],v.status_financeiro]
        .filter(Boolean).some(x=>String(x).toLowerCase().includes(q));
    });
  },[vendas,busca,filtroStatus]);

  async function aprovarLayout(v:Venda){
    if(v.data_aprovacao_layout)return;
    if(!confirm("Confirmar que o layout foi aprovado pelo cliente? A partir de agora começa o prazo de entrega."))return;
    const r=await fetch("/api/processos/"+v.id+"/aprovar-layout",{method:"POST"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível aprovar o layout.");return}
    await carregar();
  }

  async function alterarStatus(v:Venda,status:string){
    const payload:any={status};

    if(
      status==="PRENSA" &&
      v.forma_pagamento==="PIX" &&
      !v.reposicao &&
      Number(v.valor_pago||0)>0 &&
      Number(v.valor_pago||0)+0.005<Number(v.valor_total||0)*0.6
    ){
      const confirmar=confirm("O PIX está abaixo de 60%. Deseja liberar manualmente para produção?");
      if(!confirmar){await carregar();return}
      const motivo=prompt("Informe o motivo da liberação manual:");
      if(!motivo?.trim()){alert("A liberação manual exige um motivo.");await carregar();return}
      payload.liberacao_financeira_manual=true;
      payload.liberacao_financeira_motivo=motivo.trim();
    }

    const r=await fetch("/api/processos/"+v.id+"/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível alterar o status.");await carregar();return}
    await carregar();
  }

  async function alterarVendedor(v:Venda,vendedorId:string){
    const anterior=v.vendedor_id||"";
    setVendas(lista=>lista.map(item=>item.id===v.id?{
      ...item,
      vendedor_id:vendedorId||null,
      vendedor_nome:vendedores.find(x=>x.id===vendedorId)?.nome||null
    }:item));

    const r=await fetch("/api/vendas/"+v.id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({vendedor_id:vendedorId||null})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      setVendas(lista=>lista.map(item=>item.id===v.id?{
        ...item,
        vendedor_id:anterior||null,
        vendedor_nome:vendedores.find(x=>x.id===anterior)?.nome||v.vendedor_nome
      }:item));
      alert(d.erro??"Não foi possível trocar o vendedor.");
      return;
    }
    await carregar();
  }

  function abrirEdicao(v:Venda){
    setSelecionada(v);
    setErro("");
    setEditForm({
      equipe_empresa:v.equipe_empresa||"",
      vendedor_id:v.vendedor_id||"",
      status:v.status||"LAYOUT_APROVACAO"
    });
    setModal("editar");
  }

  async function salvarEdicao(e:FormEvent){
    e.preventDefault();
    if(!selecionada)return;
    setSalvando(true);setErro("");
    const r=await fetch("/api/vendas/"+selecionada.id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(editForm)
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível editar a venda.");setSalvando(false);return}
    setSalvando(false);
    setModal(null);
    await carregar();
  }

  async function abrirPagamento(v:Venda){
    setSelecionada(v);setErro("");
    const r=await fetch("/api/processos/"+v.id+"/pagamentos",{cache:"no-store"});
    const d=await r.json();
    setPagamentos(d.pagamentos??[]);
    const saldo=Math.max(0,Number(v.valor_total||0)-Number(v.valor_pago||0));
    setForm({forma:"PIX",valor:saldo?String(saldo):"",parcelas:"1",observacao:"",comprovante:null});
    setModal("pagamento");
  }

  async function registrarPagamento(e:FormEvent){
    e.preventDefault();
    if(!selecionada)return;
    setSalvando(true);setErro("");

    const fd=new FormData();
    fd.set("forma",form.forma);
    fd.set("valor",form.valor);
    fd.set("parcelas",form.parcelas);
    fd.set("observacao",form.observacao);
    if(form.comprovante)fd.set("comprovante",form.comprovante);

    const r=await fetch("/api/processos/"+selecionada.id+"/pagamentos",{method:"POST",body:fd});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível registrar o pagamento.");setSalvando(false);return}

    const detail=await fetch("/api/processos/"+selecionada.id+"/pagamentos",{cache:"no-store"});
    const dd=await detail.json();
    setPagamentos(dd.pagamentos??[]);
    if(dd.processo){
      setSelecionada((atual)=>atual?{
        ...atual,
        valor_pago:dd.processo.valor_pago ?? atual.valor_pago,
        status_financeiro:dd.processo.status_financeiro ?? atual.status_financeiro,
      }:atual);
    }
    setForm((f:any)=>({...f,valor:String(dd.processo?.saldo??""),comprovante:null,observacao:""}));
    setSalvando(false);
    await carregar();
  }

  function badgeFinanceiro(status:string|null){
    const s=status||"PENDENTE";
    return <span className={s==="PAGO"?"badge ok":s==="PARCIAL"?"badge partial":"badge off"}>{s==="PAGO"?"Pago":s==="PARCIAL"?"Parcial":"Pendente"}</span>;
  }

  return <AppShell title="Vendas"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><div className="page-kicker">COMERCIAL</div><h1>Vendas</h1><p className="muted">Pedidos aprovados, pagamentos e andamento da produção.</p></div>
      <div className="page-head-actions">
        <a className="button-secondary" href="/orcamentos">Ver Orçamentos</a>
      </div>
    </div>

    <div className="summary-strip">
      <div><span>Total de Vendas</span><strong>{vendas.length}</strong></div>
      <div><span>Em Produção</span><strong>{vendas.filter(v=>["PRENSA","COSTURA"].includes(v.status||"")).length}</strong></div>
      <div><span>Material em Loja</span><strong>{vendas.filter(v=>v.status==="MATERIAL_EM_LOJA").length}</strong></div>
      <div><span>Entregues</span><strong>{vendas.filter(v=>v.status==="ENTREGUE").length}</strong></div>
    </div>

    <div className="toolbar bs-toolbar">
      <div className="search-wrap"><span>⌕</span><input className="search" placeholder="Buscar por número, cliente, equipe ou vendedor..." value={busca} onChange={e=>setBusca(e.target.value)}/></div>
      <select value={filtroStatus} onChange={e=>setFiltroStatus(e.target.value)}>
        <option value="">Todos os status</option>
        <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
        <option value="PRENSA">Prensa</option>
        <option value="COSTURA">Costura</option>
        <option value="MATERIAL_EM_LOJA">Material em Loja</option>
        <option value="ENTREGUE">Entregue</option>
        <option value="CANCELADA">Cancelada</option>
      </select>
      <button type="button" className="button-secondary filter-clear" onClick={()=>{setBusca("");setFiltroStatus("")}}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Equipe/Empresa</th><th>Nº</th><th>Cliente</th><th>Fechamento</th>
      <th>Vendedor</th><th>Contato</th><th>Status</th><th>Financeiro</th><th>Pago</th><th>Total</th><th>Ações</th>
    </tr></thead><tbody>
      {filtradas.map(v=><tr key={v.id}>
        <td data-label="Equipe/Empresa"><strong>{v.equipe_empresa||"-"}</strong></td>
        <td data-label="Nº"><strong>#{v.numero}</strong></td>
        <td data-label="Cliente">{v.cliente_nome||"-"}</td>
        <td data-label="Fechamento">{v.data_fechamento?new Date(v.data_fechamento).toLocaleDateString("pt-BR"):"-"}</td>
        <td data-label="Vendedor">
          <select
            value={v.vendedor_id||""}
            onChange={e=>alterarVendedor(v,e.target.value)}
            aria-label={"Vendedor responsável da venda #"+v.numero}
          >
            <option value="">Sem vendedor</option>
            {vendedores.map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}
          </select>
        </td>
        <td data-label="Contato">
          {v.cliente_whatsapp?<button
            type="button"
            title="Abrir conversa no WhatsApp do sistema"
            aria-label={"Abrir conversa de "+(v.cliente_nome||"cliente")+" no WhatsApp do sistema"}
            onClick={()=>window.location.href="/whatsapp?wa="+encodeURIComponent(String(v.cliente_whatsapp).replace(/\D/g,""))}
            style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:36,height:36,borderRadius:18,border:"1px solid #d1d5db",background:"#fff",cursor:"pointer"}}
          ><WhatsappContatoIcon/></button>:"-"}
        </td>
        <td data-label="Status">
          <select value={v.status||"LAYOUT_APROVACAO"} onChange={e=>alterarStatus(v,e.target.value)}>
            <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
            <option value="PRENSA">Prensa</option>
            <option value="COSTURA">Costura</option>
            <option value="MATERIAL_EM_LOJA">Material em Loja</option>
            <option value="ENTREGUE">Entregue</option>
            <option value="CANCELADA">Cancelada</option>
          </select>
        </td>
        <td data-label="Financeiro">{badgeFinanceiro(v.status_financeiro)}</td>
        <td data-label="Pago">{Number(v.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td data-label="Total">{Number(v.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td className="actions" data-label="Ações">
          <ActionsMenu items={[
            {label:"Editar",icon:"edit",onClick:()=>abrirEdicao(v)},
            {label:"Pagamentos",icon:"payment",onClick:()=>abrirPagamento(v)}
          ]}/>
        </td>
      </tr>)}
      {!filtradas.length&&<tr><td colSpan={11} className="empty">Nenhuma venda encontrada.</td></tr>}
    </tbody></table></div>

    {modal==="editar"&&selecionada&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Editar venda #{selecionada.numero}</h2><button onClick={()=>setModal(null)}>✕</button></div>
        <form onSubmit={salvarEdicao}>
          <div className="form-grid">
            <label>Equipe/Empresa
              <input value={editForm.equipe_empresa} onChange={e=>setEditForm({...editForm,equipe_empresa:e.target.value})}/>
            </label>
            <label>Vendedor
              <select value={editForm.vendedor_id} onChange={e=>setEditForm({...editForm,vendedor_id:e.target.value})}>
                <option value="">Sem vendedor</option>
                {vendedores.map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}
              </select>
            </label>
            <label>Status
              <select value={editForm.status} onChange={e=>setEditForm({...editForm,status:e.target.value})}>
                <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
                <option value="PRENSA">Prensa</option>
                <option value="COSTURA">Costura</option>
                <option value="MATERIAL_EM_LOJA">Material em Loja</option>
                <option value="ENTREGUE">Entregue</option>
                <option value="CANCELADA">Cancelada</option>
              </select>
            </label>
          </div>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>
      </div>
    </div>}

    {modal==="pagamento"&&selecionada&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal large" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Pagamentos — Pedido #{selecionada.numero}</h2><button onClick={()=>setModal(null)}>✕</button></div>

        <div className="detail-grid">
          <div><span>Valor Total</span><strong>{Number(selecionada.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
          <div><span>Valor Pago</span><strong>{Number(selecionada.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
          <div><span>Saldo</span><strong>{Math.max(0,Number(selecionada.valor_total||0)-Number(selecionada.valor_pago||0)).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
          <div><span>Status Financeiro</span><strong>{selecionada.status_financeiro||"PENDENTE"}</strong></div>
        </div>

        <form onSubmit={registrarPagamento}>
          <h3>Registrar Pagamento</h3>
          <div className="form-grid">
            <label>Forma<select value={form.forma} onChange={e=>setForm({...form,forma:e.target.value})}><option value="PIX">PIX</option><option value="CARTAO">Cartão</option></select></label>
            {form.forma==="PIX"?<label>Valor recebido<input required type="number" step="0.01" min="0.01" value={form.valor} onChange={e=>setForm({...form,valor:e.target.value})}/></label>:<label>Parcelas<select value={form.parcelas} onChange={e=>setForm({...form,parcelas:e.target.value})}><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option></select></label>}
            <label>Comprovante (opcional)<input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e=>setForm({...form,comprovante:e.target.files?.[0]??null})}/></label>
          </div>
          <h3>Observação</h3><textarea rows={2} value={form.observacao} onChange={e=>setForm({...form,observacao:e.target.value})}/>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Registrar Pagamento"}</button></div>
        </form>

        <h3>Histórico</h3>
        <div className="table-wrap"><table className="data-table"><thead><tr>
          <th>Data</th><th>Forma</th><th>Valor</th><th>Parcelas</th><th>Comprovante</th><th>Registrado por</th>
        </tr></thead><tbody>
          {pagamentos.map(p=><tr key={p.id}>
            <td>{new Date(p.criado_em).toLocaleString("pt-BR")}</td>
            <td>{p.forma}</td>
            <td>{Number(p.valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
            <td>{p.parcelas?String(p.parcelas)+"x":"-"}</td>
            <td>{p.comprovante_nome?<a href={"/api/processos/"+selecionada.id+"/pagamentos/"+p.id+"/comprovante"} target="_blank">{p.comprovante_nome}</a>:"-"}</td>
            <td>{p.registrado_por_nome||"-"}</td>
          </tr>)}
          {!pagamentos.length&&<tr><td colSpan={6} className="empty">Nenhum pagamento registrado.</td></tr>}
        </tbody></table></div>
      </div>
    </div>}
  </main></AppShell>
}
