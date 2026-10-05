"use client";

import { useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import KpiCard from "@/components/ui/KpiCard";

type Item = {
  id:string; numero:number; equipe_empresa:string|null; data_prevista_entrega:string|null; data_aprovacao_layout:string|null;
  status:string|null; valor_total:string|number; valor_pago:string|number;
  status_financeiro:string|null; forma_pagamento:string|null; reposicao:boolean;
  liberacao_financeira_manual:boolean; liberacao_financeira_motivo:string|null;
  atualizado_em:string; cliente_nome:string|null; vendedor_nome:string|null;
  quantidade_pecas:string|number;
};

const labels:Record<string,string>={
  LAYOUT_APROVACAO:"Layout Aprovação",
  PRENSA:"Prensa",
  COSTURA:"Costura",
  MATERIAL_EM_LOJA:"Material em Loja",
  ENTREGUE:"Material Entregue",
};

export default function ProducaoPage(){
  const [itens,setItens]=useState<Item[]>([]);
  const [contadores,setContadores]=useState<any>({});
  const [busca,setBusca]=useState("");
  const [filtro,setFiltro]=useState("");

  async function carregar(){
    const q=new URLSearchParams();
    if(filtro==="ATRASADOS")q.set("atrasados","1");
    else if(filtro)q.set("status",filtro);
    const r=await fetch("/api/producao?"+q.toString(),{cache:"no-store"});
    const d=await r.json();
    setItens(d.producao??[]);
    setContadores(d.contadores??{});
  }

  useEffect(()=>{carregar()},[filtro]);

  const filtrados=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return itens;
    return itens.filter(i=>[i.numero,i.cliente_nome,i.equipe_empresa,i.vendedor_nome,labels[i.status||""]]
      .filter(Boolean).some(v=>String(v).toLowerCase().includes(q)));
  },[itens,busca]);

  async function aprovarLayout(i:Item){
    if(i.data_aprovacao_layout)return;
    if(!confirm("Confirmar que o layout foi aprovado pelo cliente? A partir de agora começa o prazo de entrega."))return;
    const r=await fetch("/api/processos/"+i.id+"/aprovar-layout",{method:"POST"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível aprovar o layout.");return}
    await carregar();
  }

  async function alterarStatus(i:Item,status:string){
    const payload:any={status};

    if(
      status==="PRENSA" &&
      i.forma_pagamento==="PIX" &&
      !i.reposicao &&
      Number(i.valor_pago||0)>0 &&
      Number(i.valor_pago||0)+0.005<Number(i.valor_total||0)*0.6
    ){
      const confirmar=confirm("O PIX está abaixo de 60%. Deseja liberar manualmente para produção?");
      if(!confirmar){await carregar();return}
      const motivo=prompt("Informe o motivo da liberação manual:");
      if(!motivo?.trim()){alert("A liberação manual exige um motivo.");await carregar();return}
      payload.liberacao_financeira_manual=true;
      payload.liberacao_financeira_motivo=motivo.trim();
    }

    const r=await fetch("/api/processos/"+i.id+"/status",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(payload)
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível alterar o status.");await carregar();return}
    await carregar();
  }

  function atraso(i:Item){
    if(!i.data_prevista_entrega||i.status==="ENTREGUE")return false;
    return new Date(i.data_prevista_entrega+"T12:00:00").getTime()<new Date().setHours(0,0,0,0);
  }

  function financeiro(i:Item){
    const s=i.status_financeiro||"PENDENTE";
    return <span className={s==="PAGO"?"badge ok":s==="PARCIAL"?"badge partial":"badge off"}>{s==="PAGO"?"Pago":s==="PARCIAL"?"Parcial":"Pendente"}</span>;
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page production-page">
    <div className="page-head bs-page-head">
      <div><h1>Produção</h1><p className="muted">Acompanhamento dos pedidos em fabricação.</p></div>
    </div>

    <div className="bp-kpi-grid production-kpi-grid">
      <KpiCard label="Layout Aprovação" value={contadores.layout_aprovacao??0} tone="primary" icon="file"/>
      <KpiCard label="Prensa" value={contadores.prensa??0} tone="accent" icon="factory"/>
      <KpiCard label="Costura" value={contadores.costura??0} tone="warning" icon="factory"/>
      <KpiCard label="Material em Loja" value={contadores.material_em_loja??0} tone="secondary" icon="box"/>
      <KpiCard label="Material Entregue" value={contadores.entregue??0} tone="success" icon="check"/>
      <KpiCard label="Atrasados" value={contadores.atrasados??0} tone="danger" icon="error"/>
    </div>

    <div className="toolbar bs-toolbar page-filter-bar">
      <div className="search-wrap"><span>⌕</span><input className="search" placeholder="Buscar pedido, cliente, equipe ou vendedor..." value={busca} onChange={e=>setBusca(e.target.value)}/></div>
      <select value={filtro} onChange={e=>setFiltro(e.target.value)}>
        <option value="">Todos os status</option>
        <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
        <option value="PRENSA">Prensa</option>
        <option value="COSTURA">Costura</option>
        <option value="MATERIAL_EM_LOJA">Material em Loja</option>
        <option value="ENTREGUE">Material Entregue</option>
        <option value="ATRASADOS">Atrasados</option>
      </select>

      <button type="button" className="button-secondary filter-clear" onClick={()=>{setBusca("");setFiltro("")}}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Nº</th><th>Cliente</th><th>Equipe</th><th>Entrega</th><th>Vendedor</th>
      <th>Status</th><th>Peças</th><th>Financeiro</th><th>Última atualização</th>
    </tr></thead><tbody>
      {filtrados.map(i=><tr key={i.id}>
        <td><strong>#{i.numero}</strong>{atraso(i)?<div><span className="badge danger">Atrasado</span></div>:null}</td>
        <td>{i.cliente_nome||"-"}</td>
        <td>{i.equipe_empresa||"-"}</td>
        <td>{i.data_prevista_entrega?new Date(i.data_prevista_entrega+"T12:00:00").toLocaleDateString("pt-BR"):i.data_aprovacao_layout?"Calculando":"Aguardando layout"}</td>
        <td>{i.vendedor_nome||"-"}</td>
        <td>
          <select value={i.status||"LAYOUT_APROVACAO"} onChange={e=>alterarStatus(i,e.target.value)}>
            <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
            <option value="PRENSA">Prensa</option>
            <option value="COSTURA">Costura</option>
            <option value="MATERIAL_EM_LOJA">Material em Loja</option>
            <option value="ENTREGUE">Material Entregue</option>
          </select>
          {i.status==="LAYOUT_APROVACAO"&&!i.data_aprovacao_layout?<div style={{marginTop:6}}><button type="button" onClick={()=>aprovarLayout(i)}>Aprovar Layout</button></div>:null}
          {i.liberacao_financeira_manual?<div className="muted" style={{fontSize:12,marginTop:4}}>Liberação financeira manual</div>:null}
        </td>
        <td>{Number(i.quantidade_pecas||0).toLocaleString("pt-BR")}</td>
        <td>{financeiro(i)}</td>
        <td>{new Date(i.atualizado_em).toLocaleString("pt-BR")}</td>
      </tr>)}
      {!filtrados.length&&<tr><td colSpan={9} className="empty">Nenhum pedido encontrado.</td></tr>}
    </tbody></table></div>
  </main></AppShell>
}
