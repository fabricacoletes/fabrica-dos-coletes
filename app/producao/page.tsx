"use client";
import {useEffect,useRef,useState} from "react";
import AppShell from "@/components/ui/AppShell";
const etapas=[['LAYOUT_APROVACAO','Layout Aprovação'],['PRENSA','Prensa'],['COSTURA','Costura'],['MATERIAL_EM_LOJA','Material em Loja'],['ENTREGUE','Entregue']] as const;
type Pedido={id:string;numero:number;cliente_nome:string; equipe_empresa:string;status:string;data_prevista_entrega:string|null;quantidade_pecas:number|string;valor_total:number|string;valor_pago:number|string};
const dinheiro=(v:number|string)=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function data(v:string|null){if(!v)return '—';const s=v.slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.split('-').reverse().join('/'):'—'}
export default function ProducaoPage(){
 const [pedidos,setPedidos]=useState<Pedido[]>([]),[contadores,setContadores]=useState<Record<string,number>>({}),[status,setStatus]=useState(''),[atrasados,setAtrasados]=useState(false),[busca,setBusca]=useState(''),[draft,setDraft]=useState<Record<string,string>>({}),[erro,setErro]=useState(''),[carregando,setCarregando]=useState(true),[salvando,setSalvando]=useState<string|null>(null),[incerto,setIncerto]=useState(false),[versao,setVersao]=useState(0);
 const enviando=useRef(false),montada=useRef(true);
 useEffect(()=>{montada.current=true;return()=>{montada.current=false}},[]);
 useEffect(()=>{
  const abort=new AbortController();setCarregando(true);setErro('');setPedidos([]);setContadores({});
  const query=new URLSearchParams();if(status)query.set('status',status);if(atrasados)query.set('atrasados','1');
  fetch('/api/producao?'+query,{cache:'no-store',signal:abort.signal}).then(async r=>{const d=await r.json();if(!r.ok||!Array.isArray(d.producao)||!d.contadores)throw Error(d.erro||'Não foi possível carregar a produção.');return d}).then(d=>{if(abort.signal.aborted)return;setPedidos(d.producao);setContadores(d.contadores);setDraft({});setIncerto(false)}).catch(e=>{if(!abort.signal.aborted)setErro(e.message||'Não foi possível carregar a produção.')}).finally(()=>{if(!abort.signal.aborted)setCarregando(false)});
  return()=>abort.abort();
 },[status,atrasados,versao]);
 async function salvar(p:Pedido){
  if(enviando.current||carregando||incerto||!draft[p.id]||draft[p.id]===p.status)return;
  enviando.current=true;setSalvando(p.id);setErro('');
  try{
   const r=await fetch('/api/processos/'+p.id+'/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:draft[p.id],status_anterior:p.status})});const d=await r.json().catch(()=>({}));if(!montada.current)return;
   if(!r.ok||d.ok!==true){if(r.status===400){setErro(d.erro||'Alteração rejeitada.');setDraft(x=>({...x,[p.id]:p.status}))}else{setIncerto(true);setErro(r.status===409?'O status foi alterado por outro atendimento. Atualize a lista antes de salvar.':'Resposta incerta. Atualize a lista antes de alterar novamente.')}return;}
   setVersao(x=>x+1);
  }catch{if(montada.current){setIncerto(true);setErro('Resposta incerta. Atualize a lista antes de alterar novamente.')}}
  finally{enviando.current=false;if(montada.current)setSalvando(null)}
 }
 const bloqueado=carregando||!!salvando;
 const visiveis=pedidos.filter(p=>[p.numero,p.cliente_nome,p.equipe_empresa].join(' ').toLocaleLowerCase('pt-BR').includes(busca.trim().toLocaleLowerCase('pt-BR')));
 return <AppShell><main className="content standalone bs-page">
  <div className="page-head"><div><h1>Produção</h1><p className="muted">Acompanhe as etapas e os prazos dos pedidos.</p></div><button className="primary" disabled={bloqueado} onClick={()=>setVersao(x=>x+1)}>Atualizar</button></div>
  <div className="summary-strip" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))'}}>{[['layout_aprovacao','Layout Aprovação'],['prensa','Prensa'],['costura','Costura'],['material_em_loja','Material em Loja'],['entregue','Material Entregue'],['atrasados','Atrasados']].map(([k,label])=><div key={k}><span>{label}</span><strong>{carregando?'—':contadores[k]??'—'}</strong></div>)}</div>
  <div className="toolbar" style={{marginTop:24,flexWrap:'wrap'}}><input className="search" aria-label="Buscar pedido, cliente ou equipe" placeholder="Buscar pedido, cliente ou equipe..." value={busca} onChange={e=>setBusca(e.target.value)}/><label>Etapa <select aria-label="Filtrar etapa" disabled={bloqueado} value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todas</option>{etapas.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label><label><input type="checkbox" style={{width:16,height:16,minHeight:16,verticalAlign:"middle",marginRight:8}} checked={atrasados} disabled={bloqueado} onChange={e=>setAtrasados(e.target.checked)}/> Somente atrasados</label><button className="button-secondary" disabled={bloqueado} onClick={()=>{setStatus('');setAtrasados(false);setBusca('')}}>Limpar filtros</button></div>
  {erro&&<p role="alert" className="error">{erro}</p>}
  {carregando?<p role="status">Carregando produção...</p>:<div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>{['Pedido','Cliente','Equipe','Peças','Entrega prevista','Total','Pago','Status','Ações'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{visiveis.map(p=><tr key={p.id}><td>{p.numero}</td><td>{p.cliente_nome||'—'}</td><td>{p.equipe_empresa||'—'}</td><td>{p.quantidade_pecas}</td><td>{data(p.data_prevista_entrega)}</td><td>{dinheiro(p.valor_total)}</td><td>{dinheiro(p.valor_pago)}</td><td><select aria-label={'Status do pedido '+p.numero} value={draft[p.id]??p.status} disabled={bloqueado||incerto} onChange={e=>setDraft(x=>({...x,[p.id]:e.target.value}))}>{!etapas.some(([k])=>k===p.status)&&<option value={p.status}>{p.status}</option>}{etapas.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></td><td><button className="primary" disabled={bloqueado||incerto||!draft[p.id]||draft[p.id]===p.status} onClick={()=>salvar(p)}>{salvando===p.id?'Salvando...':'Salvar status'}</button></td></tr>)}{!visiveis.length&&<tr><td colSpan={9}>{erro?'Lista indisponível. Clique em Atualizar.':'Nenhum pedido encontrado.'}</td></tr>}</tbody></table></div>}
 </main></AppShell>
}
