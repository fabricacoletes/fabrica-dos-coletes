"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {formatarDataCalendario} from "@/lib/data-calendario";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";
import {diaReceber,filtrarContasReceber,totaisContasReceber,FiltrosReceber} from "@/lib/receivable-filters";
import styles from "./filters.module.css";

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
  const hoje=diaReceber(new Date().toISOString(),"criado_em")!;
  const [filtros,setFiltros]=useState<Omit<FiltrosReceber,"busca">>({origem:"",situacao:"",base:"vencimento",periodo:"TODOS",mes:hoje.slice(5,7),ano:hoje.slice(0,4),inicio:"",fim:""});
  function limparFiltros(){setBusca("");setFiltros({origem:"",situacao:"",base:"vencimento",periodo:"TODOS",mes:hoje.slice(5,7),ano:hoje.slice(0,4),inicio:"",fim:""});}
  const meses=["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
  const [modal,setModal]=useState<"nova"|"pagamento"|null>(null);
  const [selecionada,setSelecionada]=useState<Conta|null>(null);
  const [form,setForm]=useState<any>(vazio);
  const [pagamento,setPagamento]=useState<any>({valor:"",observacao:""});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [usuarioId,setUsuarioId]=useState("");
  const [incerto,setIncerto]=useState(false);
  const tentativa=useRef<any>(null);
  const chave=(uid:string)=>"fdc:financeiro:"+uid+":receber";

  async function carregar(){
    const r=await fetch("/api/financeiro/receber",{cache:"no-store"});
    const d=await r.json();
    if(!r.ok)throw new Error(d.erro??"Não foi possível consultar as contas.");
    const lista=d.contas??[];
    setContas(lista);setClientes(d.clientes??[]);setUsuarioId(d.usuario_id??"");
    if(d.usuario_id&&!tentativa.current){
      try{
        const raw=localStorage.getItem(chave(d.usuario_id));
        if(raw){
          const p=JSON.parse(raw);
          if(p.usuario_id===d.usuario_id&&p.tipo==="RECEBER"){
            tentativa.current=p;setPagamento(p.payload);setSelecionada(lista.find((c:Conta)=>c.id===p.conta.id)??p.conta);
            setIncerto(true);setErro("Há uma solicitação de recebimento sem confirmação. Verifique o registro antes de criar outra baixa.");setModal("pagamento");
          }
        }
      }catch{localStorage.removeItem(chave(d.usuario_id));}
    }
  }
  useEffect(()=>{carregar().catch(e=>setErro(e.message));},[]);

  const filtradas=useMemo(()=>filtrarContasReceber(contas,{...filtros,busca},hoje),[contas,filtros,busca,hoje]);
  const totais=useMemo(()=>totaisContasReceber(filtradas),[filtradas]);
  const anos=useMemo(()=>{
    const valores=new Set<string>([filtros.ano]);
    for(let a=Number(hoje.slice(0,4))-5;a<=Number(hoje.slice(0,4))+2;a++)valores.add(String(a));
    for(const c of contas){const d=diaReceber(c[filtros.base],filtros.base);if(d)valores.add(d.slice(0,4));}
    return [...valores].sort((a,b)=>Number(b)-Number(a));
  },[contas,filtros.base,filtros.ano,hoje]);
  const intervaloInvalido=filtros.periodo==="INTERVALO"&&filtros.inicio&&filtros.fim&&filtros.inicio>filtros.fim;
  const periodoAtivo=filtros.periodo==="MES"||filtros.periodo==="ANO"||filtros.periodo==="INTERVALO"&&Boolean(filtros.inicio||filtros.fim);

  function abrirNova(){setErro("");setForm(vazio);setModal("nova")}
  function abrirPagamento(c:Conta){
    if(c.origem!=="MANUAL")return;
    setSelecionada(c);setErro("");setIncerto(false);tentativa.current=null;
    setPagamento({valor:String(Number(c.saldo||0)),observacao:"",solicitacao_id:crypto.randomUUID()});
    setModal("pagamento");
  }

  async function criar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");
    const r=await fetch("/api/financeiro/receber",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível salvar.");setSalvando(false);return}
    setModal(null);setSalvando(false);await carregar();
  }

  async function receber(e:FormEvent){
    e.preventDefault();if(!selecionada||!usuarioId||salvando)return;
    setSalvando(true);setErro("");
    const persistida=tentativa.current??{usuario_id:usuarioId,tipo:"RECEBER",conta:{id:selecionada.id,origem:"MANUAL",cliente_nome:selecionada.cliente_nome,saldo:selecionada.saldo,valor:selecionada.valor,valor_pago:selecionada.valor_pago,status:selecionada.status},payload:{...pagamento}};
    tentativa.current=persistida;localStorage.setItem(chave(usuarioId),JSON.stringify(persistida));
    try{
      const r=await fetch("/api/financeiro/receber/"+persistida.conta.id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(persistida.payload)});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){
        if(r.status>=500||d.resultado_incerto){setIncerto(true);setErro(d.erro??"Resultado incerto. Use Verificar registro.");}
        else{localStorage.removeItem(chave(usuarioId));tentativa.current=null;setIncerto(false);setErro(d.erro??"Não foi possível registrar o recebimento.");}
        return;
      }
      localStorage.removeItem(chave(usuarioId));tentativa.current=null;setIncerto(false);setModal(null);await carregar();
    }catch{setIncerto(true);setErro("Não foi possível confirmar o resultado. A solicitação foi preservada; use Verificar registro.")}
    finally{setSalvando(false)}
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
      <button className="primary" onClick={abrirNova} title={"+ Nova Conta Manual"} data-ui-action="add">+ Conta manual</button>
    </div>

    {incerto&&tentativa.current&&modal!=="pagamento"&&<div role="alert" className="login-error">Há uma solicitação de recebimento sem confirmação. <button type="button" onClick={()=>setModal("pagamento")} data-ui-action="neutral">Recuperar solicitação</button></div>}
    <div className="summary-strip">
      <div><span>Total</span><strong>{totais.total.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Recebido</span><strong>{totais.pago.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      <div><span>Em aberto</span><strong>{totais.saldo.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
    </div>

    <section className={styles.filters} aria-label="Filtros de contas a receber">
      <div className={styles.grid}>
        <label>Filtrar por<select value={filtros.base} onChange={e=>setFiltros({...filtros,base:e.target.value as FiltrosReceber["base"]})}><option value="vencimento">Vencimento</option><option value="criado_em">Venda / cadastro</option></select></label>
        <label>Período<select value={filtros.periodo} onChange={e=>setFiltros({...filtros,periodo:e.target.value as FiltrosReceber["periodo"]})}><option value="TODOS">Todos os períodos</option><option value="MES">Mês e ano</option><option value="ANO">Ano completo</option><option value="INTERVALO">Personalizado</option></select></label>
        {filtros.periodo==="MES"&&<label>Mês<select value={filtros.mes} onChange={e=>setFiltros({...filtros,mes:e.target.value})}>{meses.map((m,i)=><option key={m} value={String(i+1).padStart(2,"0")}>{m}</option>)}</select></label>}
        {(filtros.periodo==="MES"||filtros.periodo==="ANO")&&<label>Ano<select value={filtros.ano} onChange={e=>setFiltros({...filtros,ano:e.target.value})}>{anos.map(a=><option key={a} value={a}>{a}</option>)}</select></label>}
        {filtros.periodo==="INTERVALO"&&<><label>De<input type="date" value={filtros.inicio} onChange={e=>setFiltros({...filtros,inicio:e.target.value})}/></label><label>Até<input type="date" value={filtros.fim} onChange={e=>setFiltros({...filtros,fim:e.target.value})}/></label></>}
        <label>Situação<select value={filtros.situacao} onChange={e=>setFiltros({...filtros,situacao:e.target.value})}><option value="">Todas</option><option value="ABERTO">Em aberto</option><option value="VENCIDO">Vencidas</option><option value="PARCIAL">Parcialmente recebidas</option><option value="PENDENTE">Sem recebimento</option><option value="PAGO">Quitadas</option></select></label>
        <label>Origem<select value={filtros.origem} onChange={e=>setFiltros({...filtros,origem:e.target.value})}><option value="">Todas</option><option value="VENDA">Vendas</option><option value="MANUAL">Manuais</option></select></label>
      </div>
      <p className={styles.note}>Os totais acompanham os filtros e mostram os valores acumulados dessas contas. “Recebido” não representa apenas os pagamentos realizados no período. {periodoAtivo&&"Contas sem a data escolhida ficam fora deste período. Para vê-las, selecione Todos os períodos."}</p>
      {intervaloInvalido&&<p role="alert" className={styles.error}>A data inicial deve ser anterior ou igual à data final.</p>}
    </section>
    <div className="toolbar">

      <input className="search" placeholder="Buscar por cliente, pedido ou status..." value={busca} onChange={e=>setBusca(e.target.value)}/>
    
      <button type="button" className="button-secondary filter-clear" onClick={limparFiltros} data-ui-action="neutral">Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())} data-ui-action="neutral">Buscar</button>
    </div>

    <p className={styles.count} role="status">{filtradas.length} de {contas.length} contas · {filtros.base==="vencimento"?"Período por vencimento":"Período por venda/cadastro"}</p>
    {erro&&!modal&&<p role="alert" className="login-error">{erro}</p>}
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
        <td>{formatarDataCalendario(c.vencimento)??"-"}</td>
        <td>{statusBadge(c)}</td>
        <td className="actions">
          <ActionsMenu items={[
            ...(c.origem==="MANUAL"&&Number(c.saldo||0)>0?[{label:"Registrar Recebimento",icon:"payment" as const,onClick:()=>abrirPagamento(c)}]:[]),
            ...(c.origem==="VENDA"?[{label:"Ver Venda",icon:"open" as const,href:"/vendas"}]:[])
          ]}/>
        </td>
      </tr>)}
      {!filtradas.length&&<tr><td colSpan={9} className="empty">Nenhuma conta encontrada.</td></tr>}
    </tbody></table></div>

    {modal==="nova"&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Nova conta a receber</h2><button onClick={()=>setModal(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button></div>
        <form onSubmit={criar}>
          <div className="form-grid">
            <label className="span2">Cliente cadastrado
              <select value={form.cliente_id} onChange={e=>setForm({...form,cliente_id:e.target.value,cliente_nome_manual:""})}>
                <option value="">Outro / não cadastrado</option>
                {clientes.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
            {!form.cliente_id?<label>Nome do cliente<input required value={form.cliente_nome_manual} onChange={e=>setForm({...form,cliente_nome_manual:e.target.value})}/></label>:null}
            <label className="span2">Descrição *<input required value={form.descricao} onChange={e=>setForm({...form,descricao:e.target.value})}/></label>
            <label>Valor *<input required type="number" min="0.01" step="0.01" value={form.valor} onChange={e=>setForm({...form,valor:e.target.value})}/></label>
            <label>Vencimento<input type="date" value={form.vencimento} onChange={e=>setForm({...form,vencimento:e.target.value})}/></label>
          </div>
          <h3>Observações</h3><textarea rows={3} value={form.observacoes} onChange={e=>setForm({...form,observacoes:e.target.value})}/>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button type="button" onClick={()=>setModal(null)} data-ui-action="neutral">Cancelar</button><button className="primary" type="submit" disabled={salvando} data-ui-action="neutral">{salvando?"Salvando...":"Salvar"}</button></div>
        </form>
      </div>
    </div>}

    {modal==="pagamento"&&selecionada&&<div className="modal-backdrop" onMouseDown={()=>!salvando&&setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>Registrar Recebimento</h2><button onClick={()=>!salvando&&setModal(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button></div>
        <form onSubmit={receber}>
          <p><strong>{selecionada.cliente_nome}</strong> · saldo {Number(selecionada.saldo||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
          <fieldset disabled={salvando||incerto} style={{border:0,padding:0,margin:0}}><label>Valor recebido *<input required type="number" min="0.01" step="0.01" value={pagamento.valor} onChange={e=>setPagamento({...pagamento,valor:e.target.value})}/></label>
          <h3>Observação</h3><textarea rows={3} value={pagamento.observacao} onChange={e=>setPagamento({...pagamento,observacao:e.target.value})}/></fieldset>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button type="button" onClick={()=>!salvando&&setModal(null)} data-ui-action="neutral">Fechar</button><button className="primary" type="submit" disabled={salvando} data-ui-action="neutral">{salvando?"Salvando...":incerto?"Verificar registro":"Confirmar"}</button></div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}

