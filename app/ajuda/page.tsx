"use client";
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";
import {FormEvent,useEffect,useRef,useState} from "react";
import AppShell from "@/components/ui/AppShell";
import {STATUS_SUPORTE,promptParaChatGPTWork} from "@/lib/support-rules";
import styles from "./support.module.css";
type Ticket={id:string;numero:number;titulo:string;status:keyof typeof STATUS_SUPORTE;pagina:string;resumo?:string;analise_erro?:string;autor_nome:string};
type Message={id:string;autor_tipo:string;autor_nome:string;texto:string;criado_em:string};
type Attachment={id:string;mensagem_id:string;nome:string};
export default function AjudaPage(){
 const [tickets,setTickets]=useState<Ticket[]>([]),[selected,setSelected]=useState<Ticket|null>(null),[messages,setMessages]=useState<Message[]>([]),[attachments,setAttachments]=useState<Attachment[]>([]);
 const [novo,setNovo]=useState(false),[texto,setTexto]=useState(""),[pedido,setPedido]=useState(""),[esperado,setEsperado]=useState(""),[pagina,setPagina]=useState("/");
 const [files,setFiles]=useState<File[]>([]),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [operador,setOperador]=useState(false),[equipe,setEquipe]=useState(false),[podeResponder,setPodeResponder]=useState(false);
 const key=useRef(""),input=useRef<HTMLInputElement>(null),requestVersion=useRef(0),promptRef=useRef<HTMLTextAreaElement>(null);
 const activeId=selected?.id;
 async function carregarLista(){
  const r=await fetch("/api/ajuda"+(equipe?"?equipe=1":""),{cache:"no-store"}),d=await r.json();if(!r.ok)throw Error(d.erro);
  setTickets(d.chamados);setOperador(d.operador);
 }
 async function abrir(id:string){
  const v=++requestVersion.current;
  const r=await fetch("/api/ajuda/"+id,{cache:"no-store"}),d=await r.json();if(!r.ok)throw Error(d.erro);
  if(v!==requestVersion.current)return;
  if(new URLSearchParams(window.location.search).get("chamado")!==id)window.history.replaceState({},"","/ajuda?chamado="+encodeURIComponent(id));
  setPodeResponder(d.pode_responder);setSelected(d.chamado);setMessages(d.mensagens);setAttachments(d.anexos);setNovo(false);
 }
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search),origem=params.get("origem"),chamado=params.get("chamado");
  if(chamado)abrir(chamado).catch(e=>setError(e.message));
  else if(origem){setPagina(origem);setNovo(true);}
  key.current=crypto.randomUUID();
 },[]);
 useEffect(()=>{setLoading(true);carregarLista().catch(e=>setError(e.message)).finally(()=>setLoading(false));},[equipe]);
 useEffect(()=>{
  if(novo||busy)return;
  const timer=window.setInterval(()=>{if(document.hidden)return;carregarLista().catch(()=>{});if(activeId)abrir(activeId).catch(()=>{});},15000);
  return ()=>window.clearInterval(timer);
 },[activeId,novo,busy,equipe]);
 function novoChamado(){window.history.replaceState({},"","/ajuda");requestVersion.current++;setNovo(true);setSelected(null);setMessages([]);setAttachments([]);setTexto("");setPedido("");setEsperado("");setFiles([]);setError("");key.current=crypto.randomUUID();}
 function addFiles(incoming:File[]){
  const merged=[...files,...incoming];if(merged.length>3){setError("Envie até 3 prints por mensagem.");return;}
  if(merged.some(f=>!/^image\/(png|jpeg)$/.test(f.type)||f.size>5*1024*1024)){setError("Use PNG ou JPG com até 5 MB por print.");return;}
  setFiles(merged);setError("");
 }
 async function enviar(e:FormEvent){
  e.preventDefault();if(busy)return;setBusy(true);setError("");setNotice("");
  try{
   const form=new FormData();form.set("texto",texto);form.set("pedido",pedido);form.set("esperado",esperado);form.set("pagina",pagina);form.set("solicitacao_id",key.current);
   for(const f of files)form.append("arquivos",f);
   const r=await fetch("/api/ajuda"+(novo?"":"/"+selected!.id),{method:"POST",body:form}),d=await r.json();
   if(!r.ok)throw Error(d.erro);
   key.current=crypto.randomUUID();setTexto("");setPedido("");setEsperado("");setFiles([]);if(input.current)input.current.value="";
   await carregarLista();await abrir(d.id);setNotice("Solicitação preparada. Copie o prompt e cole no ChatGPT Work conectado ao GitHub e Railway. Anexe os prints lá também.");
  }catch(e:any){setError(e.message||"Não foi possível confirmar o envio. Confira seus chamados antes de tentar novamente.");}
  finally{setBusy(false);}
 }
 async function acao(acao:string){
  if(!selected||busy)return;setBusy(true);setError("");
  try{
   const r=await fetch("/api/ajuda/"+selected.id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({acao})}),d=await r.json();
   if(!r.ok)throw Error(d.erro);await carregarLista();await abrir(selected.id);
  }catch(e:any){setError(e.message||"Não foi possível atualizar.");}finally{setBusy(false);}
 }
 function escolher(t:Ticket){if(busy)return;setError("");setTexto("");setFiles([]);key.current=crypto.randomUUID();abrir(t.id).catch(e=>setError(e.message));}
 const prompt=selected?promptParaChatGPTWork(selected,messages,attachments):"";
 async function copiarPrompt(){
  try{await navigator.clipboard.writeText(prompt);setNotice("Prompt copiado! Cole no chat do CHATGPT WORK já conectado ao GitHub e ao Railway. Anexe os prints separadamente.");}
  catch{promptRef.current?.focus();promptRef.current?.select();setNotice("Selecione o texto abaixo e use Ctrl+C. Depois cole no ChatGPT Work e anexe os prints.");}
 }
 const data=(s:string)=>new Date(s).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
 return <AppShell title="Central de Ajuda"><main className={"content standalone "+styles.root}>
  <div className={styles.heading}><div><h1>Como podemos ajudar?</h1><p>Descreva a dificuldade e prepare o texto para levar ao ChatGPT Work.</p></div><button className="primary" onClick={novoChamado} disabled={busy} data-ui-action="add">＋ Pedir ajuda</button></div>
  <div className={styles.info}><strong>Use um chat do CHATGPT WORK conectado ao GitHub e ao Railway.</strong><ol><li>Escreva o problema e salve os prints nesta página.</li><li>Clique em <strong>Preparar solicitação</strong> e depois em <strong>Copiar prompt</strong>.</li><li>Cole o texto no chat do Work já conectado e anexe os prints separadamente. O modo Chat comum não substitui o Work para essa tarefa.</li></ol><span>A preparação usa um modelo fixo e não faz chamadas à API de IA.</span></div>
  {error&&<p role="alert" className={styles.error}>{error}</p>}{notice&&<p role="status" className={styles.notice}>{notice}</p>}
  <div className={styles.layout}>
   <aside className={styles.list}><div className={styles.listHead}><h2>{equipe?"Chamados da equipe":"Meus chamados"}</h2>{operador&&<label><input type="checkbox" checked={equipe} onChange={e=>setEquipe(e.target.checked)}/> Ver equipe</label>}</div>
    {loading?<p>Carregando…</p>:!tickets.length?<p className={styles.empty}>Seus pedidos de ajuda aparecerão aqui.</p>:tickets.map(t=><button disabled={busy} className={styles.ticket+(selected?.id===t.id?" "+styles.active:"")} key={t.id} onClick={()=>escolher(t)}><small>Chamado #{t.numero} · {STATUS_SUPORTE[t.status]||t.status}</small><strong>{t.titulo}</strong>{equipe&&<span>{t.autor_nome}</span>}</button>)}
   </aside>
   <section className={styles.panel}>
    {novo?<><h2>Novo pedido de ajuda</h2><p className={styles.subtle}>Página de origem: {pagina}</p></>:selected?<><div className={styles.detailHead}><div><small>Chamado #{selected.numero}</small><h2>{selected.titulo}</h2></div><span className={styles.status}>{STATUS_SUPORTE[selected.status]||selected.status}</span></div>
     <div className={styles.workBox}><h3>Levar esta solicitação ao ChatGPT Work</h3><p>Copie para o chat do <strong>ChatGPT Work</strong> que já está conectado ao <strong>GitHub e Railway</strong>. Os prints não são copiados junto com o texto.</p><button className="primary" disabled={busy} onClick={copiarPrompt} title={"Copiar prompt para o ChatGPT Work"} data-ui-action="neutral">Copiar prompt</button><label htmlFor="work-prompt">Texto preparado<textarea id="work-prompt" ref={promptRef} className={styles.workPrompt} readOnly rows={10} value={prompt}/></label>{!!attachments.length&&<div className={styles.feedback}>{attachments.map(a=><a className="button-secondary" key={a.id} href={"/api/ajuda/"+selected.id+"/anexos/"+a.id} download={a.nome} data-ui-action="neutral">Baixar print: {a.nome}</a>)}</div>}</div>
     <div className={styles.messages}>{messages.map(m=><article key={m.id} className={styles.message+(m.autor_tipo==="FUNCIONARIO"?" "+styles.employee:"")}><small>{m.autor_nome} · {data(m.criado_em)}</small><p>{m.texto}</p><div className={styles.previews}>{attachments.filter(a=>a.mensagem_id===m.id).map(a=><a key={a.id} href={"/api/ajuda/"+selected.id+"/anexos/"+a.id} target="_blank" rel="noopener noreferrer"><img src={"/api/ajuda/"+selected.id+"/anexos/"+a.id} alt={a.nome}/><span>{a.nome}</span></a>)}</div></article>)}</div>
     <div className={styles.feedback}>{selected.status!=="RESOLVIDO"?<button className="primary" disabled={busy} onClick={()=>acao("resolver")} data-ui-action="neutral">✓ Resolvido</button>:<button disabled={busy} onClick={()=>acao("reabrir")} title={"Ainda preciso de ajuda"} data-ui-action="neutral">Preciso de ajuda</button>}
      {selected.status!=="RESOLVIDO"&&<button disabled={busy} onClick={()=>{setNotice("Acrescente abaixo o que continua acontecendo.");document.getElementById("support-message")?.focus();}} title={"Ainda preciso de ajuda"} data-ui-action="neutral">Preciso de ajuda</button>}

     </div>

    </>:<div className={styles.empty}><h2>O suporte começa por aqui</h2><p>Prepare uma solicitação com texto e prints. Depois copie o prompt e leve ao ChatGPT Work já conectado ao GitHub e Railway.</p><button className="primary" onClick={novoChamado} data-ui-action="add">Pedir ajuda</button></div>}
    {(novo||selected&&selected.status!=="RESOLVIDO"&&podeResponder)&&<form className={styles.composer} onSubmit={enviar} onPaste={e=>{const incoming=Array.from(e.clipboardData.files);if(incoming.length){e.preventDefault();addFiles(incoming);}}}>
     <label htmlFor="support-message">{novo?"O que aconteceu ou em que você precisa de ajuda?":"Acrescente uma informação"}<textarea id="support-message" required minLength={5} maxLength={8000} rows={4} value={texto} onChange={e=>setTexto(e.target.value)} placeholder="Ex.: Ao mudar o pedido para Em Produção, a data mudou no calendário…" disabled={busy}/></label>
     {novo&&<details><summary>Informações adicionais (opcional)</summary><div className={styles.extra}><label>Número do pedido<input value={pedido} onChange={e=>setPedido(e.target.value)} maxLength={30} placeholder="Ex.: 3085"/></label><label>O que você esperava que acontecesse?<textarea value={esperado} onChange={e=>setEsperado(e.target.value)} maxLength={2000} rows={2}/></label></div></details>}
     <input ref={input} hidden type="file" accept="image/png,image/jpeg" multiple onChange={e=>{addFiles(Array.from(e.target.files||[]));e.target.value="";}}/>
     {!!files.length&&<ul className={styles.fileList}>{files.map((f,i)=><li key={i}>{f.name}<button type="button" disabled={busy} onClick={async()=>{if(await confirmarExclusao("Remover este print da solicitação?"))setFiles(files.filter((_,n)=>n!==i));}} aria-label={"Remover "+f.name} data-ui-icon="true" data-ui-action="delete">×</button></li>)}</ul>}
     <p className={styles.subtle}>Você pode colar prints aqui (Ctrl+V) ou anexar até 3 imagens PNG/JPG de 5 MB. Depois de copiar o prompt, anexe os prints também no ChatGPT Work. Evite enviar senhas e dados pessoais desnecessários.</p>
     <div className={styles.composerActions}><button type="button" disabled={busy} onClick={()=>input.current?.click()} data-ui-action="neutral">📎 Anexar print</button><button className="primary" type="submit" disabled={busy||texto.trim().length<5} title={"Salvar informações e atualizar prompt"} data-ui-action="neutral">{busy?"Preparando…":novo?"Preparar solicitação":"Atualizar prompt"}</button></div>
    </form>}
   </section>
  </div>
 </main></AppShell>;
}


