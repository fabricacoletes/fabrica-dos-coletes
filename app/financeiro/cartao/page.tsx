"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import {formatarDataCalendario} from "@/lib/data-calendario";
import AppShell from "@/components/ui/AppShell";
type Pendente = {
  id:string; numero:number; valor_total:string|number; parcelas_cartao:number|null;
  data_fechamento:string|null; cliente_nome:string|null; repassado:string|number;
  saldo_repasse:string|number;
};
type Repasse = {
  id:string; processo_id:string|null; valor_bruto:string|number; valor_liquido:string|number;
  taxa:string|number; modo_taxa:string; data_repasse:string; observacao:string|null;
  processo_numero:number|null; cliente_nome:string|null; registrado_por_nome:string|null;
};

export default function CartaoPage(){
  const [pendentes,setPendentes]=useState<Pendente[]>([]);
  const [repasses,setRepasses]=useState<Repasse[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState(false);
  const [form,setForm]=useState<any>({
    processo_id:"",modo_taxa:"LIQUIDO",valor_bruto:"",valor_liquido:"",
    taxa:"0",data_repasse:"",observacao:""
  });
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [usuarioId,setUsuarioId]=useState("");

  const tentativa = useRef<any>(null);
  const [incerto,setIncerto] = useState(false);
  const chave=(uid:string)=>"fdc:financeiro:"+uid+":cartao";
  function fechar(){ if(!salvando) setModal(false); }

  async function carregar(){
    try {
      const r=await fetch("/api/financeiro/cartao",{cache:"no-store"});
      const d=await r.json();
      if (!r.ok) throw new Error(d.erro??"Não foi possível consultar os repasses.");
      const lista=d.pendentes??[];
      setPendentes(lista);
      setRepasses(d.repasses??[]);
      setUsuarioId(d.usuario_id??"");
      if(d.usuario_id&&!tentativa.current){
        try{
          const raw=localStorage.getItem(chave(d.usuario_id));
          if(raw){
            const p=JSON.parse(raw);
            if(p.usuario_id===d.usuario_id&&p.tipo==="CARTAO"){
              tentativa.current=p.payload;setForm(p.payload);setIncerto(true);setModal(true);
              setErro("Há uma solicitação de repasse sem confirmação. Verifique o registro antes de criar outro lançamento.");
              return;
            }
          }
        }catch{localStorage.removeItem(chave(d.usuario_id));}
      }
      setErro("");
    } catch (error:any) {
      setErro(error?.message??"Não foi possível consultar os repasses.");
    }
  }

  useEffect(()=>{carregar()},[]);

  function abrir(p?:Pendente){
    if(salvando || incerto){setModal(true);return;}
    tentativa.current=null;
    const hoje=new Date().toISOString().slice(0,10);
    const bruto=p?String(Number(p.saldo_repasse||0)):"";
    setErro("");
    setForm({
      processo_id:p?.id??"",
      modo_taxa:"LIQUIDO",
      valor_bruto:bruto,
      valor_liquido:bruto,
      taxa:"0",
      data_repasse:hoje,
      observacao:""
    });
    setModal(true);
  }

  function selecionar(id:string){
    const p=pendentes.find(x=>x.id===id);
    const bruto=p?String(Number(p.saldo_repasse||0)):"";
    setForm((f:any)=>({...f,processo_id:id,valor_bruto:bruto,valor_liquido:bruto,taxa:"0"}));
  }

  async function salvar(e:FormEvent){
    e.preventDefault();
    if(salvando)return;
    if(!usuarioId){setErro("Não foi possível identificar o usuário da solicitação. Atualize a página.");return;}
    setSalvando(true);setErro("");
    if(!tentativa.current)tentativa.current={...form,solicitacao_id:crypto.randomUUID()};
    localStorage.setItem(chave(usuarioId),JSON.stringify({usuario_id:usuarioId,tipo:"CARTAO",payload:tentativa.current}));

    try {
      const r=await fetch("/api/financeiro/cartao",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify(tentativa.current)
      });
      const d=await r.json().catch(()=>({}));
      if (!r.ok || d.ok!==true) {
        if(r.status>=500 || r.ok || d.resultado_incerto) setIncerto(true);
        else {localStorage.removeItem(chave(usuarioId));tentativa.current=null;setIncerto(false);}
        setErro(d.erro??"Não foi possível registrar o repasse.");
        return;
      }
      localStorage.removeItem(chave(usuarioId));tentativa.current=null;setIncerto(false);
      setModal(false);
      await carregar();
    } catch {
      setIncerto(true);
      setErro("Não foi possível confirmar o resultado. A solicitação foi preservada; você pode fechar ou recarregar e depois usar Verificar registro.");
    } finally {
      setSalvando(false);
    }
  }

  const q=busca.trim().toLowerCase();
  const pendentesFiltrados=useMemo(()=>!q?pendentes:pendentes.filter(p=>[p.numero,p.cliente_nome].filter(Boolean).some(v=>String(v).toLowerCase().includes(q))),[pendentes,q]);
  const repassesFiltrados=useMemo(()=>!q?repasses:repasses.filter(r=>[r.processo_numero,r.cliente_nome,r.registrado_por_nome].filter(Boolean).some(v=>String(v).toLowerCase().includes(q))),[repasses,q]);
  const totalPendente=pendentes.reduce((s,p)=>s+Number(p.saldo_repasse||0),0);

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Recebimentos de cartão</h1>
        <p className="muted">A venda fica paga para o cliente, mas o caixa só recebe quando a operadora repassa.</p>
      </div>
      <button className="primary" onClick={()=>abrir()} title={"+ Registrar Repasse"} data-ui-action="neutral">+ Registrar Repasse</button>
    </div>

    {erro&&!modal&&<div role="alert" className="login-error">{erro}</div>}
    {incerto&&tentativa.current&&!modal&&<div role="alert" className="login-error">Há uma solicitação de repasse sem confirmação. <button type="button" onClick={()=>setModal(true)} data-ui-action="neutral">Recuperar solicitação</button></div>}
    <div className="summary-strip">
      <div><span>A receber da operadora</span><strong>{totalPendente.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Vendas aguardando repasse</span><strong>{pendentes.length}</strong></div>
    </div>

    <div className="toolbar" style={{marginTop:24}}>
      <input className="search" placeholder="Buscar por pedido ou cliente..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")} data-ui-action="neutral">Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())} data-ui-action="neutral">Buscar</button>
    </div>

    <h2 style={{marginTop:28}}>Aguardando repasse</h2>
    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Pedido</th><th>Cliente</th><th>Venda</th><th>Parcelas</th><th>Liquidado</th><th>Falta liquidar</th><th>Ações</th>
    </tr></thead><tbody>
      {pendentesFiltrados.map(p=><tr key={p.id}>
        <td><strong>#{p.numero}</strong></td>
        <td>{p.cliente_nome||"-"}</td>
        <td>{Number(p.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td>{p.parcelas_cartao?String(p.parcelas_cartao)+"x":"-"}</td>
        <td>{Number(p.repassado||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td><strong>{Number(p.saldo_repasse||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></td>
        <td><button onClick={()=>abrir(p)} title={"Registrar Repasse"} data-ui-action="neutral">Registrar repasse</button></td>
      </tr>)}
      {!pendentes.length&&<tr><td colSpan={7} className="empty">Nenhuma venda aguardando repasse.</td></tr>}
    </tbody></table></div>

    <h2 style={{marginTop:28}}>Histórico de repasses</h2>
    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Data</th><th>Pedido</th><th>Cliente</th><th>Modo</th><th>Bruto</th><th>Taxa</th><th>Líquido</th><th>Registrado por</th>
    </tr></thead><tbody>
      {repassesFiltrados.map(r=><tr key={r.id}>
        <td>{formatarDataCalendario(r.data_repasse)??"-"}</td>
        <td>{r.processo_numero?"#"+r.processo_numero:"-"}</td>
        <td>{r.cliente_nome||"-"}</td>
        <td>{r.modo_taxa==="SEPARAR"?"Taxa separada":"Somente líquido"}</td>
        <td>{Number(r.valor_bruto||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td>{Number(r.taxa||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td><strong>{Number(r.valor_liquido||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></td>
        <td>{r.registrado_por_nome||"-"}</td>
      </tr>)}
      {!repasses.length&&<tr><td colSpan={8} className="empty">Nenhum repasse registrado.</td></tr>}
    </tbody></table></div>

    {modal&&<div className="modal-backdrop" onMouseDown={fechar}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Registrar Repasse do cartão</h2><button onClick={fechar} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button></div>
        <form onSubmit={salvar}>
          <fieldset disabled={salvando||incerto} style={{border:0,padding:0,margin:0}}><div className="form-grid">
            <label className="span2">Venda *
              <select required value={form.processo_id} onChange={e=>selecionar(e.target.value)}>
                <option value="">Selecione</option>
                {pendentes.map(p=><option key={p.id} value={p.id}>#{p.numero} — {p.cliente_nome||"Cliente"} — saldo {Number(p.saldo_repasse||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</option>)}
              </select>
            </label>

            <label>Como tratar a taxa?
              <select value={form.modo_taxa} onChange={e=>setForm({...form,modo_taxa:e.target.value})}>
                <option value="LIQUIDO">Registrar somente o líquido</option>
                <option value="SEPARAR">Separar taxa como despesa</option>
              </select>
            </label>

            <label>Valor bruto liquidado *
              <input required type="number" min="0.01" step="0.01" value={form.valor_bruto}
                onChange={e=>setForm({...form,valor_bruto:e.target.value})}/>
            </label>

            {form.modo_taxa==="LIQUIDO"
              ? <label>Valor líquido recebido *
                  <input required type="number" min="0.01" step="0.01" value={form.valor_liquido}
                    onChange={e=>setForm({...form,valor_liquido:e.target.value})}/>
                </label>
              : <label>Taxa do cartão *
                  <input required type="number" min="0" step="0.01" value={form.taxa}
                    onChange={e=>setForm({...form,taxa:e.target.value})}/>
                </label>
            }

            <label>Data do repasse *
              <input required type="date" value={form.data_repasse}
                onChange={e=>setForm({...form,data_repasse:e.target.value})}/>
            </label>
          </div>

          {form.modo_taxa==="LIQUIDO"
            ? <p className="muted">No Fluxo de Caixa aparecerá somente o valor líquido recebido.</p>
            : <p className="muted">No Fluxo de Caixa aparecerão o valor bruto como entrada e a taxa como saída separada.</p>
          }

          <h3>Observação</h3>
          <textarea rows={3} value={form.observacao} onChange={e=>setForm({...form,observacao:e.target.value})}/>

          </fieldset>
          {erro&&<div className="login-error">{erro}</div>}

          <div className="modal-footer">
            <button type="button" onClick={fechar} data-ui-action="neutral">Cancelar</button>
            <button className="primary" type="submit" disabled={salvando} title={"Verificar registro"} data-ui-action="neutral">{salvando?"Salvando...":incerto?"Verificar registro":"Registrar repasse"}</button>
          </div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}

