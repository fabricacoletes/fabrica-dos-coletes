"use client";

import { useEffect, useState } from "react";

import AppShell from "@/components/ui/AppShell";
type Movimento = {
  id:string; data:string; natureza:"ENTRADA"|"SAIDA"; origem:string;
  valor:string|number; forma:string|null; processo_numero:number|null;
  nome:string|null; observacao:string|null;
};

export default function FluxoCaixaPage(){
  const hoje=new Date();
  const primeiro=new Date(hoje.getFullYear(),hoje.getMonth(),1);
  const ultimo=new Date(hoje.getFullYear(),hoje.getMonth()+1,1);

  const [inicio,setInicio]=useState(primeiro.toISOString().slice(0,10));
  const [fim,setFim]=useState(new Date(ultimo.getTime()-86400000).toISOString().slice(0,10));
  const [movimentos,setMovimentos]=useState<Movimento[]>([]);
  const [resumo,setResumo]=useState<any>({entradas:0,saidas:0,saldo:0});

  async function carregar(){
    const inicioIso=new Date(inicio+"T00:00:00").toISOString();
    const fimExclusivo=new Date(new Date(fim+"T00:00:00").getTime()+86400000).toISOString();
    const q=new URLSearchParams({inicio:inicioIso,fim:fimExclusivo});
    const r=await fetch("/api/financeiro/fluxo-caixa?"+q.toString(),{cache:"no-store"});
    const d=await r.json();
    setMovimentos(d.movimentos??[]);
    setResumo(d.resumo??{entradas:0,saidas:0,saldo:0});
  }

  useEffect(()=>{carregar()},[inicio,fim]);

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Fluxo de caixa</h1><p className="muted">Entradas recebidas e pagamentos efetivamente realizados.</p></div>
    </div>

    <div className="toolbar">
      <label>De <input type="date" value={inicio} onChange={e=>setInicio(e.target.value)}/></label>
      <label>Até <input type="date" value={fim} onChange={e=>setFim(e.target.value)}/></label>
      <button type="button" className="button-secondary filter-clear" onClick={()=>{setInicio(primeiro.toISOString().slice(0,10));setFim(new Date(ultimo.getTime()-86400000).toISOString().slice(0,10))}} data-ui-action="neutral">Limpar</button>
      <button type="button" className="primary filter-search" onClick={carregar} data-ui-action="neutral">Buscar</button>
    </div>

    <div className="summary-strip">
      <div><span>Entradas</span><strong>{Number(resumo.entradas||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Saídas</span><strong>{Number(resumo.saidas||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Saldo do período</span><strong>{Number(resumo.saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
    </div>

    <div className="table-wrap mobile-cards-table" style={{marginTop:24}}><table className="data-table"><thead><tr>
      <th>Data</th><th>Tipo</th><th>Origem</th><th>Pedido</th><th>Cliente</th><th>Forma</th><th>Descrição</th><th>Valor</th>
    </tr></thead><tbody>
      {movimentos.map(m=><tr key={m.origem+"-"+m.id}>
        <td>{m.origem==="CARTAO"||m.origem==="TAXA_CARTAO" ? new Date(m.data).toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo"}) : new Date(m.data).toLocaleString("pt-BR")}</td>
        <td><span className={m.natureza==="ENTRADA"?"badge ok":"badge danger"}>{m.natureza==="ENTRADA"?"Entrada":"Saída"}</span></td>
        <td>{m.origem==="VENDA"?"Venda":m.origem==="MANUAL"?"Recebimento manual":m.origem==="CARTAO"?"Repasse do cartão":m.origem==="TAXA_CARTAO"?"Taxa do cartão":"Conta a pagar"}</td>
        <td>{m.processo_numero?"#"+m.processo_numero:"-"}</td>
        <td>{m.nome||"-"}</td>
        <td>{m.forma||"-"}</td>
        <td>{m.observacao||"-"}</td>
        <td><strong>{Number(m.valor||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></td>
      </tr>)}
      {!movimentos.length&&<tr><td colSpan={8} className="empty">Nenhum movimento neste período.</td></tr>}
    </tbody></table></div>
  </main></AppShell>
}


