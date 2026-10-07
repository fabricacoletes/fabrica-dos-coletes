"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import AppShell from "@/components/ui/AppShell";

type NodeType="start"|"customer"|"ai"|"condition"|"catalog"|"collect"|"label"|"pdf"|"payment"|"human"|"finish";
type FlowNode={id:string;type:NodeType;title:string;text:string;x:number;y:number;choices?:string[]};
type FlowEdge={id:string;from:string;to:string;label?:string};

const tipos:{type:NodeType;label:string;desc:string;icon:string}[]=[
  {type:"customer",label:"Mensagem do cliente",desc:"Exemplo ou entrada esperada",icon:"💬"},
  {type:"ai",label:"Resposta da I.A.",desc:"Mensagem automática e botões",icon:"🤖"},
  {type:"condition",label:"Condição",desc:"Cria ramificações no fluxo",icon:"⑂"},
  {type:"catalog",label:"Enviar catálogo",desc:"Usa mídias cadastradas",icon:"🖼️"},
  {type:"collect",label:"Coleta de dados",desc:"Campos necessários do atendimento",icon:"🧾"},
  {type:"label",label:"Etiqueta",desc:"Aplica uma etiqueta à conversa",icon:"🏷️"},
  {type:"pdf",label:"Gerar orçamento PDF",desc:"Gera orçamento automático",icon:"📄"},
  {type:"payment",label:"Pagamento",desc:"Aguarda ou valida pagamento",icon:"💳"},
  {type:"human",label:"Atendimento humanizado",desc:"Direciona para um atendente",icon:"👤"},
  {type:"finish",label:"Finalizar",desc:"Encerra este caminho",icon:"🏁"}
];

const cores:Record<NodeType,string>={
  start:"#64748b",customer:"#16a34a",ai:"#2563eb",condition:"#7c3aed",catalog:"#f59e0b",
  collect:"#8b5cf6",label:"#0ea5e9",pdf:"#ef4444",payment:"#059669",human:"#e11d48",finish:"#dc2626"
};

function idNovo(prefix:string){return prefix+"-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,6)}

export default function WhatsappFlowPage(){
  const canvasRef=useRef<HTMLDivElement|null>(null);
  const [nome,setNome]=useState("Fluxo principal");
  const [nodes,setNodes]=useState<FlowNode[]>([]);
  const [edges,setEdges]=useState<FlowEdge[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [connecting,setConnecting]=useState<string|null>(null);
  const [saving,setSaving]=useState(false);
  const [status,setStatus]=useState("");
  const [publishedAt,setPublishedAt]=useState<string|null>(null);
  const [zoom,setZoom]=useState(1);

  async function carregar(){
    const r=await fetch("/api/whatsapp/fluxo",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setStatus(d.erro||"Não foi possível carregar o fluxo.");return}
    setNome(d.fluxo?.nome||"Fluxo principal");
    setNodes(d.fluxo?.rascunho?.nodes||[]);
    setEdges(d.fluxo?.rascunho?.edges||[]);
    setPublishedAt(d.fluxo?.publicado_em||null);
  }

  useEffect(()=>{carregar()},[]);

  const selectedNode=useMemo(()=>nodes.find(n=>n.id===selected)||null,[nodes,selected]);

  function addNode(type:NodeType){
    const meta=tipos.find(t=>t.type===type);
    const canvas=canvasRef.current;
    const x=Math.max(40,(canvas?.scrollLeft||0)+120);
    const y=Math.max(40,(canvas?.scrollTop||0)+120);
    const n:FlowNode={
      id:idNovo(type),type,
      title:meta?.label||"Novo bloco",
      text:type==="ai"?"Digite a mensagem que a I.A. enviará.":type==="customer"?"Digite uma mensagem de exemplo do cliente.":"",
      x,y,
      choices:type==="ai"||type==="condition"?[]:undefined
    };
    setNodes(v=>[...v,n]);
    setSelected(n.id);
  }

  function patchNode(patch:Partial<FlowNode>){
    if(!selected)return;
    setNodes(v=>v.map(n=>n.id===selected?{...n,...patch}:n));
  }

  function removeNode(id:string){
    setNodes(v=>v.filter(n=>n.id!==id));
    setEdges(v=>v.filter(e=>e.from!==id&&e.to!==id));
    if(selected===id)setSelected(null);
    if(connecting===id)setConnecting(null);
  }

  function completeConnection(target:string){
    if(!connecting||connecting===target){setConnecting(null);return}
    if(edges.some(e=>e.from===connecting&&e.to===target)){setConnecting(null);return}
    setEdges(v=>[...v,{id:idNovo("edge"),from:connecting,to:target}]);
    setConnecting(null);
  }

  function dragEnd(e:React.DragEvent, id:string){
    const rect=canvasRef.current?.getBoundingClientRect();
    if(!rect)return;
    const x=(e.clientX-rect.left+(canvasRef.current?.scrollLeft||0))/zoom-130;
    const y=(e.clientY-rect.top+(canvasRef.current?.scrollTop||0))/zoom-26;
    setNodes(v=>v.map(n=>n.id===id?{...n,x:Math.max(20,x),y:Math.max(20,y)}:n));
  }

  async function salvar(){
    setSaving(true);setStatus("");
    const r=await fetch("/api/whatsapp/fluxo",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({nome,rascunho:{nodes,edges}})});
    const d=await r.json().catch(()=>({}));
    setSaving(false);
    setStatus(r.ok?"Rascunho salvo.":d.erro||"Não foi possível salvar.");
  }

  async function publicar(){
    await salvar();
    if(!window.confirm("Publicar esta versão do fluxo? O atendimento real ainda continuará desligado enquanto a IA estiver desativada."))return;
    const r=await fetch("/api/whatsapp/fluxo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({acao:"publicar"})});
    const d=await r.json().catch(()=>({}));
    if(r.ok){setPublishedAt(d.publicado_em||new Date().toISOString());setStatus("Versão publicada.");}
    else setStatus(d.erro||"Não foi possível publicar.");
  }

  const byId=useMemo(()=>Object.fromEntries(nodes.map(n=>[n.id,n])),[nodes]);

  return <AppShell title="Fluxo da IA">
    <main className="flow-page">
      <div className="flow-topbar">
        <div>
          <a href="/whatsapp" className="flow-back">← Voltar para What's App</a>
          <h1>Editor Visual de Fluxo da IA</h1>
          <p>Monte, edite e conecte cada etapa do atendimento automático.</p>
        </div>
        <div className="flow-top-actions">
          <button className="button-secondary" onClick={()=>setStatus("O simulador será conectado a este mesmo fluxo na próxima etapa.")}>▶ Testar fluxo</button>
          <button className="button-secondary" onClick={salvar} disabled={saving}>{saving?"Salvando...":"Salvar rascunho"}</button>
          <button className="primary" onClick={publicar}>Publicar</button>
        </div>
      </div>

      {status?<div className="flow-status">{status}</div>:null}

      <div className="flow-editor">
        <aside className="flow-palette">
          <div className="flow-palette-head">
            <strong>Adicionar nós</strong>
            <small>Clique para adicionar ao fluxo</small>
          </div>
          <input className="flow-search" placeholder="Buscar blocos..." readOnly/>
          <div className="flow-palette-list">
            {tipos.map(t=><button key={t.type} onClick={()=>addNode(t.type)}>
              <span className="flow-palette-icon" style={{background:cores[t.type]+"16",color:cores[t.type]}}>{t.icon}</span>
              <span><b>{t.label}</b><small>{t.desc}</small></span>
              <em>＋</em>
            </button>)}
          </div>
          <div className="flow-version">
            <b>Versão publicada</b>
            <span>{publishedAt?new Date(publishedAt).toLocaleString("pt-BR"):"Ainda não publicada"}</span>
          </div>
        </aside>

        <section className="flow-canvas-wrap">
          <div className="flow-canvas-toolbar">
            <span>{connecting?"Clique na entrada do bloco de destino":"Arraste os blocos para organizar"}</span>
            <div>
              <button onClick={()=>setZoom(v=>Math.max(.65,Math.round((v-.1)*10)/10))}>−</button>
              <b>{Math.round(zoom*100)}%</b>
              <button onClick={()=>setZoom(v=>Math.min(1.4,Math.round((v+.1)*10)/10))}>＋</button>
            </div>
          </div>
          <div ref={canvasRef} className="flow-canvas">
            <div className="flow-world" style={{transform:"scale("+zoom+")"}}>
              <svg className="flow-lines" width="2600" height="1300">
                {edges.map(e=>{
                  const a=byId[e.from],b=byId[e.to]; if(!a||!b)return null;
                  const x1=a.x+260,y1=a.y+70,x2=b.x,y2=b.y+70;
                  const mx=(x1+x2)/2;
                  return <g key={e.id}>
                    <path d={"M "+x1+" "+y1+" C "+mx+" "+y1+", "+mx+" "+y2+", "+x2+" "+y2} fill="none" stroke="#475569" strokeWidth="2"/>
                    <circle cx={x2} cy={y2} r="4" fill="#16a34a"/>
                    {e.label?<text x={mx} y={(y1+y2)/2-7} textAnchor="middle" className="flow-edge-label">{e.label}</text>:null}
                  </g>
                })}
              </svg>

              {nodes.map(n=><article
                key={n.id}
                className={"flow-node "+(selected===n.id?"selected":"")}
                style={{left:n.x,top:n.y,borderTopColor:cores[n.type]}}
                draggable
                onDragEnd={e=>dragEnd(e,n.id)}
                onClick={()=>setSelected(n.id)}
              >
                <button className="flow-port input" title="Usar como destino" onClick={e=>{e.stopPropagation();completeConnection(n.id)}}/>
                <div className="flow-node-head">
                  <span style={{background:cores[n.type]+"16",color:cores[n.type]}}>{tipos.find(t=>t.type===n.type)?.icon||"▶"}</span>
                  <div><b>{n.title}</b><small>{tipos.find(t=>t.type===n.type)?.label||n.type}</small></div>
                  <button onClick={e=>{e.stopPropagation();removeNode(n.id)}}>×</button>
                </div>
                {n.text?<div className="flow-node-text">{n.text}</div>:null}
                {n.choices?.length?<div className="flow-node-choices">{n.choices.map(c=><span key={c}>{c}</span>)}</div>:null}
                <button className={"flow-port output "+(connecting===n.id?"active":"")} title="Criar conexão" onClick={e=>{e.stopPropagation();setConnecting(connecting===n.id?null:n.id)}}/>
              </article>)}
            </div>
          </div>
        </section>

        <aside className="flow-inspector">
          <h3>Configurações</h3>
          {selectedNode?<div className="flow-fields">
            <label>Tipo<input value={tipos.find(t=>t.type===selectedNode.type)?.label||selectedNode.type} readOnly/></label>
            <label>Título<input value={selectedNode.title} onChange={e=>patchNode({title:e.target.value})}/></label>
            <label>Mensagem / conteúdo<textarea rows={8} value={selectedNode.text} onChange={e=>patchNode({text:e.target.value})}/></label>
            {(selectedNode.type==="ai"||selectedNode.type==="condition")?<label>Botões / opções <small>Uma opção por linha</small><textarea rows={6} value={(selectedNode.choices||[]).join("\n")} onChange={e=>patchNode({choices:e.target.value.split("\n").map(x=>x.trim()).filter(Boolean)})}/></label>:null}
            <div className="flow-position"><span>X: {Math.round(selectedNode.x)}</span><span>Y: {Math.round(selectedNode.y)}</span></div>
            <button className="danger-link" onClick={()=>removeNode(selectedNode.id)}>Excluir bloco</button>
          </div>:<p className="muted">Selecione um bloco no fluxo para editar seu conteúdo.</p>}

          <hr/>
          <h3>Conexões</h3>
          {selectedNode?edges.filter(e=>e.from===selectedNode.id||e.to===selectedNode.id).map(e=><div key={e.id} className="flow-edge-row">
            <span>{e.from===selectedNode.id?"→ "+(byId[e.to]?.title||e.to):"← "+(byId[e.from]?.title||e.from)}</span>
            <input value={e.label||""} placeholder="Rótulo" onChange={ev=>setEdges(v=>v.map(x=>x.id===e.id?{...x,label:ev.target.value}:x))}/>
            <button onClick={()=>setEdges(v=>v.filter(x=>x.id!==e.id))}>×</button>
          </div>):null}
        </aside>
      </div>
    </main>
  </AppShell>
}
