"use client";
import {useCallback,useEffect,useState} from "react";
import AppShell from "@/components/ui/AppShell";
type Entry={id:string;tipo:"COMANDO"|"FLUXO";frase:string;comando:string|null;ocorrencias:number;estado:string;motivo:string;confianca:number;atualizado_em:string};
export default function AprendizadoPage(){
 const [items,setItems]=useState<Entry[]>([]);
 const [loading,setLoading]=useState(false);
 const [status,setStatus]=useState("");
 const [frase,setFrase]=useState("");
 const [motivo,setMotivo]=useState("");
 const [testes,setTestes]=useState<any>(null);
 const [testando,setTestando]=useState(false);
 const load=useCallback(async()=>{
  setLoading(true);
  try{const r=await fetch("/api/whatsapp/aprendizado",{cache:"no-store"});const d=await r.json();if(!r.ok)throw Error(d.erro||"Falha ao consultar");setItems(d.aprendizados||[]);}
  catch(e:any){setStatus(String(e.message||e));}finally{setLoading(false);}
 },[]);
 useEffect(()=>{load();},[load]);
 async function executarTestes(){
  setTestando(true);setStatus("");
  try{const r=await fetch("/api/whatsapp/aprendizado/testes",{cache:"no-store"});const d=await r.json();if(!r.ok)throw Error(d.erro||"Falha ao executar testes");setTestes(d);}
  catch(e:any){setStatus(String(e.message||e));}finally{setTestando(false);}
 }
 async function action(acao:string,id?:string){
  setStatus("");
  try{
   const r=await fetch("/api/whatsapp/aprendizado",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({acao,id,frase,motivo})});
   const d=await r.json();if(!r.ok)throw Error(d.erro||"Falha ao salvar");
   setStatus(acao==="SUGERIR_FLUXO"?"Sugestão registrada para aprovação.":"Decisão registrada. O fluxo visual não foi alterado.");
   if(acao==="SUGERIR_FLUXO"){setFrase("");setMotivo("");}
   await load();
  }catch(e:any){setStatus(String(e.message||e));}
 }
 return <AppShell title="Aprendizado da IA"><main className="content standalone bs-page">
  <div className="page-head bs-page-head"><div><h1>Aprendizado da IA</h1><p className="muted">Gatilhos de comandos são aprendidos com validação; mudanças no fluxo exigem aprovação humana.</p></div>
  <button type="button" className="button-secondary" onClick={load} disabled={loading} data-ui-action="neutral">{loading?"Atualizando...":"Atualizar"}</button></div>
  {status?<div className="bp-panel" role="status" style={{marginBottom:16}}>{status}</div>:null}
  <div className="bp-panel" style={{marginBottom:16}}>
   <h2>Segurança do aprendizado</h2>
   <p>Um gatilho novo só é incorporado automaticamente a um comando ativo depois de três ocorrências válidas, com correspondência de alta confiança e sem conflito com outros comandos. A Chave Geral desligada impede novos aprendizados em conversas.</p>
   <p>As sugestões de alteração de fluxo não criam nem excluem blocos: ao aprovar, você autoriza a preparação da edição, que deve ser revisada no Editor Visual antes de qualquer publicação.</p>
   <a href="/whatsapp/fluxo" className="button-secondary" style={{display:"inline-block",textDecoration:"none"}} data-ui-action="neutral">Abrir Editor Visual</a>
  </div>
  <div className="bp-panel" style={{marginBottom:16}}>
   <h2>Testes de segurança do aprendizado</h2>
   <p>Valida regras de intenção, repetição, duplicidade e aprovação sem enviar WhatsApp, consultar OpenAI ou modificar comandos.</p>
   <button type="button" className="button-secondary" disabled={testando} onClick={executarTestes} title={"Executar simulações"} data-ui-action="neutral">{testando?"Executando...":"Simular"}</button>
   {testes?<div style={{marginTop:12}}>
    <strong>{testes.aprovados}/{testes.total} cenários aprovados · {testes.falhas} falhas</strong>
    <p className="muted">{testes.aviso}</p>
    <div style={{border:"1px solid #e2e8f0",borderRadius:8,padding:10,marginBottom:10}}>
      <strong>Estado real dos comandos (somente leitura)</strong>
      {(testes.statusComandos||[]).map((c:any)=><p key={c.comando} style={{margin:"5px 0"}}>{c.comando}: <strong>{c.estado==="ATIVO_AUTOMATICO"?"Ativo e automático":c.estado==="SOMENTE_MANUAL"?"Somente manual":c.estado==="INATIVO"?"Inativo":"Não encontrado"}</strong>{c.alerta?" — aprendizado não aplicará gatilhos automaticamente enquanto permanecer assim.":""}{c.motivo?<span style={{display:"block",fontSize:12,opacity:.8}}>{c.motivo}</span>:null}</p>)}
      <p className="muted" style={{fontSize:12}}>As simulações abaixo usam cadastros fictícios em memória; não ligam comandos que estejam desativados no sistema.</p>
    </div>
    <div style={{display:"grid",gap:5}}>{(testes.cenarios||[]).map((t:any)=><div key={t.numero} style={{borderBottom:"1px solid #ddd",padding:"5px 0"}}>
      <b>{t.aprovado?"✓":"⚠"} {t.numero}. {t.nome}</b> — {t.obtido}
      {!t.aprovado?<div>Esperado: {t.esperado}</div>:null}
     </div>)}</div>
   </div>:null}
  </div>
  <div className="bp-panel" style={{marginBottom:16}}>
   <h2>Sugerir melhoria no fluxo</h2>
   <label>Mensagem ou situação identificada<input value={frase} onChange={e=>setFrase(e.target.value)} placeholder="Ex.: Quero acompanhar a produção"/></label>
   <label>Motivo da sugestão<input value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Descreva o ajuste necessário"/></label>
   <button type="button" className="primary" disabled={!frase.trim()||!motivo.trim()} onClick={()=>action("SUGERIR_FLUXO")} title={"Registrar para aprovação"} data-ui-action="neutral">Sugerir melhoria</button>
  </div>
  <div className="bp-panel"><h2>Histórico e aprovações</h2>
   {!items.length?<p className="muted">Nenhum aprendizado registrado ainda. O sistema não altera seus comandos enquanto a automação estiver desligada.</p>:
   <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse"}}>
   <thead><tr><th align="left">Tipo</th><th align="left">Mensagem</th><th align="left">Destino</th><th align="left">Ocorrências</th><th align="left">Estado</th><th align="left">Ações</th></tr></thead>
   <tbody>{items.map(item=><tr key={item.id}>
    <td style={{padding:8,borderBottom:"1px solid #e2e8f0"}}>{item.tipo}</td>
    <td style={{padding:8,borderBottom:"1px solid #e2e8f0"}}>{item.frase}<div className="muted" style={{fontSize:12}}>{item.motivo}</div></td>
    <td>{item.comando||"Editor Visual"}</td><td>{item.ocorrencias}</td><td>{item.estado}</td>
    <td>{item.tipo==="FLUXO"&&item.estado==="PENDENTE_APROVACAO"?<div style={{display:"flex",gap:8}}>
      <button className="primary" onClick={()=>action("APROVAR",item.id)} data-ui-action="neutral">Aprovar</button>
      <button className="button-secondary" onClick={()=>action("DESCARTAR",item.id)} data-ui-action="neutral">Descartar</button>
    </div>:<span className="muted">—</span>}</td>
   </tr>)}</tbody></table></div>}
  </div>
 </main></AppShell>;
}

