"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import AppShell from "@/components/ui/AppShell";
import {diaMovimentoCaixa,filtrarMovimentosCaixa,totaisMovimentosCaixa,ORIGENS_CAIXA,FiltrosCaixa,MovimentoCaixa} from "@/lib/cash-flow-filters";
import styles from "../receber/filters.module.css";

const meses=["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const formas:Record<string,string>={PIX:"Pix",DINHEIRO:"Dinheiro",CARTAO:"Cartão",CARTAO_CREDITO:"Cartão de crédito",CARTAO_DEBITO:"Cartão de débito",SEM_FORMA:"Não informada"};
const moeda=(v:number)=>v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
function filtrosVazios(hoje:string):FiltrosCaixa{return {periodo:"TODOS",mes:hoje.slice(5,7),ano:hoje.slice(0,4),inicio:"",fim:"",natureza:"",origem:"",forma:"",busca:""};}

export default function FluxoCaixaPage(){
 const hoje=diaMovimentoCaixa(new Date().toISOString())!;
 const [filtros,setFiltros]=useState<FiltrosCaixa>(()=>filtrosVazios(hoje));
 const [movimentos,setMovimentos]=useState<MovimentoCaixa[]>([]);
 const [erro,setErro]=useState("");
 const [carregando,setCarregando]=useState(true);
 const requisicao=useRef(0);
 async function carregar(){
  const id=++requisicao.current;setCarregando(true);setErro("");
  try{
   const r=await fetch("/api/financeiro/fluxo-caixa",{cache:"no-store"}),d=await r.json();
   if(!r.ok)throw Error(d.erro||"Não foi possível consultar o fluxo de caixa.");
   if(id===requisicao.current)setMovimentos(d.movimentos??[]);
  }catch(e:any){if(id===requisicao.current)setErro(e.message||"Não foi possível atualizar os movimentos.");}
  finally{if(id===requisicao.current)setCarregando(false);}
 }
 useEffect(()=>{void carregar();return ()=>{requisicao.current++;};},[]);
 const filtrados=useMemo(()=>filtrarMovimentosCaixa(movimentos,filtros),[movimentos,filtros]);
 const resumo=useMemo(()=>totaisMovimentosCaixa(filtrados),[filtrados]);
 const anos=useMemo(()=>{
  const lista=new Set<string>([filtros.ano]);
  for(let a=Number(hoje.slice(0,4))-5;a<=Number(hoje.slice(0,4))+2;a++)lista.add(String(a));
  for(const m of movimentos){const dia=diaMovimentoCaixa(m.data);if(dia)lista.add(dia.slice(0,4));}
  return [...lista].sort((a,b)=>Number(b)-Number(a));
 },[movimentos,filtros.ano,hoje]);
 const formasDisponiveis=useMemo(()=>[...new Set(movimentos.map(m=>m.forma||"SEM_FORMA"))].sort(),[movimentos]);
 const intervaloInvalido=filtros.periodo==="INTERVALO"&&filtros.inicio&&filtros.fim&&filtros.inicio>filtros.fim;

 return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
  <div className="page-head bs-page-head"><div><h1>Fluxo de caixa</h1><p className="muted">Entradas recebidas e pagamentos efetivamente realizados.</p></div></div>
  <div className="summary-strip">
   <div><span>Entradas</span><strong>{moeda(resumo.entradas)}</strong></div>
   <div><span>Saídas</span><strong>{moeda(resumo.saidas)}</strong></div>
   <div><span>Saldo filtrado</span><strong>{moeda(resumo.saldo)}</strong></div>
  </div>
  <section className={styles.filters} aria-label="Filtros do fluxo de caixa">
   <div className={styles.grid}>
    <label>Período<select value={filtros.periodo} onChange={e=>setFiltros({...filtros,periodo:e.target.value as FiltrosCaixa["periodo"]})}><option value="TODOS">Todos os períodos</option><option value="MES">Mês e ano</option><option value="ANO">Ano completo</option><option value="INTERVALO">Personalizado</option></select></label>
    {filtros.periodo==="MES"&&<label>Mês<select value={filtros.mes} onChange={e=>setFiltros({...filtros,mes:e.target.value})}>{meses.map((m,i)=><option key={m} value={String(i+1).padStart(2,"0")}>{m}</option>)}</select></label>}
    {(filtros.periodo==="MES"||filtros.periodo==="ANO")&&<label>Ano<select value={filtros.ano} onChange={e=>setFiltros({...filtros,ano:e.target.value})}>{anos.map(a=><option key={a} value={a}>{a}</option>)}</select></label>}
    {filtros.periodo==="INTERVALO"&&<><label>De<input type="date" value={filtros.inicio} onChange={e=>setFiltros({...filtros,inicio:e.target.value})}/></label><label>Até<input type="date" value={filtros.fim} onChange={e=>setFiltros({...filtros,fim:e.target.value})}/></label></>}
    <label>Tipo<select value={filtros.natureza} onChange={e=>setFiltros({...filtros,natureza:e.target.value})}><option value="">Entradas e saídas</option><option value="ENTRADA">Entradas</option><option value="SAIDA">Saídas</option></select></label>
    <label>Origem<select value={filtros.origem} onChange={e=>setFiltros({...filtros,origem:e.target.value})}><option value="">Todas</option>{Object.entries(ORIGENS_CAIXA).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
    <label>Forma de pagamento<select value={filtros.forma} onChange={e=>setFiltros({...filtros,forma:e.target.value})}><option value="">Todas</option>{formasDisponiveis.map(f=><option key={f} value={f}>{formas[f]||f}</option>)}</select></label>
   </div>
   <p className={styles.note}>O período considera a data de cada movimento, no horário de Salvador. Os totais acompanham todos os filtros. O saldo é a diferença entre as entradas e saídas selecionadas, não o saldo acumulado do caixa.</p>
   {intervaloInvalido&&<p role="alert" className={styles.error}>A data inicial deve ser anterior ou igual à data final.</p>}
  </section>
  <div className="toolbar">
   <input className="search" aria-label="Buscar movimentos" placeholder="Buscar por cliente, pedido ou descrição..." value={filtros.busca} onChange={e=>setFiltros({...filtros,busca:e.target.value})}/>
   <button type="button" className="button-secondary filter-clear" data-ui-action="neutral" onClick={()=>setFiltros(filtrosVazios(hoje))}>Limpar</button>
   <button type="button" className="primary filter-search" data-ui-action="neutral" onClick={carregar} disabled={carregando}>{carregando?"Buscando…":"Buscar"}</button>
  </div>
  {erro&&<p role="alert" className="login-error">{erro}</p>}
  <p className={styles.count} role="status">{carregando?"Carregando movimentos…":`${filtrados.length} de ${movimentos.length} movimentos`}</p>
  <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr><th>Data</th><th>Tipo</th><th>Origem</th><th>Pedido</th><th>Cliente</th><th>Forma</th><th>Descrição</th><th>Valor</th></tr></thead><tbody>
   {filtrados.map(m=><tr key={m.origem+"-"+m.id}>
    <td>{m.origem==="CARTAO"||m.origem==="TAXA_CARTAO"?new Date(m.data).toLocaleDateString("pt-BR",{timeZone:"America/Bahia"}):new Date(m.data).toLocaleString("pt-BR",{timeZone:"America/Bahia"})}</td>
    <td><span className={m.natureza==="ENTRADA"?"badge ok":"badge danger"}>{m.natureza==="ENTRADA"?"Entrada":"Saída"}</span></td>
    <td>{ORIGENS_CAIXA[m.origem]||m.origem}</td><td>{m.processo_numero?"#"+m.processo_numero:"-"}</td><td>{m.nome||"-"}</td><td>{m.forma?(formas[m.forma]||m.forma):"-"}</td><td>{m.observacao||"-"}</td><td><strong>{moeda(Number(m.valor||0))}</strong></td>
   </tr>)}
   {!filtrados.length&&<tr><td colSpan={8} className="empty">{carregando?"Carregando…":"Nenhum movimento encontrado com os filtros selecionados."}</td></tr>}
  </tbody></table></div>
 </main></AppShell>;
}
