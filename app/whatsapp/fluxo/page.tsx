"use client";
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WheelEvent } from "react";
import AppShell from "@/components/ui/AppShell";
import {resolverEscolhaPublicada,opcoesQueExigemConexao} from "@/lib/whatsapp-menu-choice";

type NodeType="start"|"customer"|"ai"|"condition"|"catalog"|"collect"|"label"|"pdf"|"payment"|"human"|"finish";
type FlowNode={
  id:string;
  type:NodeType;
  title:string;
  text:string;
  x:number;
  y:number;
  choices?:string[];
  examples?:string[];
  instruction?:string;
};
type FlowEdge={id:string;from:string;to:string;label?:string;sourceHandle?:string};
type SimMessage={id:string;role:"customer"|"ai"|"system";text:string;nodeId?:string};
type FollowupConfig={id:string;contexto:"ORCAMENTO"|"REPOSICAO";horas:number;texto:string;ativo:boolean};

const WORLD_WIDTH=24000;
const WORLD_HEIGHT=14000;
const MIN_ZOOM=.15;
const MAX_ZOOM=1.6;

const tipos:{type:NodeType;label:string;desc:string;icon:string}[]=[
  {type:"customer",label:"Mensagem do cliente",desc:"Exemplos e frases possíveis",icon:"💬"},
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

const customerPresets=[
  "Quero ver os produtos",
  "Quero um orçamento",
  "Quero 30 camisas",
  "Quero 20 camisas e 20 shorts",
  "Quero camisa dupla face",
  "Qual a diferença da face única para dupla face?",
  "Qual a diferença da camisa dupla face?",
  "E o short dupla face?",
  "Tenho dúvida",
  "Quero alterar algo",
  "Pode aprovar",
  "Orçamento aprovado",
  "Qual o PIX?",
  "Me manda a chave PIX",
  "Segue o comprovante",
  "Preciso de uma reposição",
  "Qual o prazo de entrega?",
  "Consegue entregar antes?",
  "Por enquanto vou deixar para depois"
];

const cores:Record<NodeType,string>={
  start:"#64748b",customer:"#16a34a",ai:"#2563eb",condition:"#7c3aed",catalog:"#f59e0b",
  collect:"#8b5cf6",label:"#0ea5e9",pdf:"#ef4444",payment:"#059669",human:"#e11d48",finish:"#dc2626"
};

function idNovo(prefix:string){return prefix+"-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,6)}

export default function WhatsappFlowPage(){
  const [areaExpandida,setAreaExpandida]=useState(false);
  const canvasRef=useRef<HTMLDivElement|null>(null);
  const worldRef=useRef<HTMLDivElement|null>(null);
  const sourceHandleRefs=useRef<Record<string,HTMLButtonElement|null>>({});
  const targetHandleRefs=useRef<Record<string,HTMLButtonElement|null>>({});
  const [portPositions,setPortPositions]=useState<Record<string,{x:number;y:number}>>({});
  const [nome,setNome]=useState("Fluxo principal");
  const [nodes,setNodes]=useState<FlowNode[]>([]);
  const [edges,setEdges]=useState<FlowEdge[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [connecting,setConnecting]=useState<{from:string;label?:string;sourceHandle?:string}|null>(null);
  const [saving,setSaving]=useState(false);
  const [testing30,setTesting30]=useState(false);
  const [testReport,setTestReport]=useState<any>(null);
  const [repairPreview,setRepairPreview]=useState<any>(null);
  const [repairBusy,setRepairBusy]=useState(false);
  const [conversationalReview,setConversationalReview]=useState<any>(null);
  const [reviewingConversation,setReviewingConversation]=useState(false);
  const [catalogReport,setCatalogReport]=useState<any>(null);
  const [semanticReport,setSemanticReport]=useState<any>(null);
  const [semanticRunning,setSemanticRunning]=useState(false);
  const [authorizationReport,setAuthorizationReport]=useState<any>(null);
  const [authorizationRunning,setAuthorizationRunning]=useState(false);
  const [integratedReports,setIntegratedReports]=useState<Record<string,any>>({});
  const [integratedBusy,setIntegratedBusy]=useState<string|null>(null);
  const [testingCatalog,setTestingCatalog]=useState(false);
  const [status,setStatus]=useState("");
  const [publishedAt,setPublishedAt]=useState<string|null>(null);
  const [zoom,setZoom]=useState(.75);
  const [paletteSearch,setPaletteSearch]=useState("");
  const [showPresets,setShowPresets]=useState(true);
  const [simOpen,setSimOpen]=useState(false);
  const [simNodeId,setSimNodeId]=useState<string|null>(null);
  const [simMessages,setSimMessages]=useState<SimMessage[]>([]);
  const [simInput,setSimInput]=useState("");
  const [simHistory,setSimHistory]=useState<string[]>([]);
  const [waConfig,setWaConfig]=useState<any>(null);
  const [modalFollowups,setModalFollowups]=useState(false);
  const [followups,setFollowups]=useState<FollowupConfig[]>([]);
  const [salvandoFollowups,setSalvandoFollowups]=useState(false);

  async function carregar(){
    const r=await fetch("/api/whatsapp/fluxo",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setStatus(d.erro||"Não foi possível carregar o fluxo.");return}
    setNome(d.fluxo?.nome||"Fluxo principal");
    const loadedNodes:FlowNode[]=d.fluxo?.rascunho?.nodes||[];
    const loadedEdges:FlowEdge[]=d.fluxo?.rascunho?.edges||[];
    const norm=(s:string)=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    const migratedEdges=loadedEdges.map((edge:FlowEdge)=>{
      if(edge.sourceHandle)return edge;
      const node=loadedNodes.find(n=>n.id===edge.from);
      if(!node?.choices?.length)return {...edge,sourceHandle:"__default"};
      const el=norm(edge.label||"");
      let choice=node.choices.find(ch=>norm(ch)===el);
      if(!choice){
        choice=node.choices.find(ch=>{
          const nc=norm(ch);
          return el&&nc&&(el.includes(nc)||nc.includes(el));
        });
      }
      if(!choice&&node.id==="boas-vindas"){
        if(el.includes("produto"))choice=node.choices.find(ch=>norm(ch).includes("ver produtos"));
        else if(el.includes("orcamento"))choice=node.choices.find(ch=>norm(ch).includes("orcamento"));
        else if(el.includes("reposicao"))choice=node.choices.find(ch=>norm(ch).includes("reposicao"));
        else if(el.includes("atendente")||el.includes("humano"))choice=node.choices.find(ch=>norm(ch).includes("atendente"));
      }
      return {...edge,sourceHandle:choice||"__default"};
    });
    setNodes(loadedNodes);
    setEdges(migratedEdges);
    setPublishedAt(d.fluxo?.publicado_em||null);
    const cfg=await fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(x=>x.json()).catch(()=>null);
    if(cfg){
      setWaConfig(cfg);
      setFollowups(Array.isArray(cfg.followups_config)?cfg.followups_config:[]);
    }
    window.setTimeout(()=>fitFlow(),80);
  }

  useEffect(()=>{carregar()},[]);

  const selectedNode=useMemo(()=>nodes.find(n=>n.id===selected)||null,[nodes,selected]);
  const byId=useMemo(()=>Object.fromEntries(nodes.map(n=>[n.id,n])),[nodes]);

  const flowValidation=useMemo(()=>{
    const nodeProblems:Record<string,string[]>={};
    const edgeProblems=new Set<string>();
    const addNodeProblem=(id:string,msg:string)=>{
      nodeProblems[id]=nodeProblems[id]||[];
      if(!nodeProblems[id].includes(msg))nodeProblems[id].push(msg);
    };

    const incoming=new Map<string,number>();
    const outgoing=new Map<string,number>();
    nodes.forEach(n=>{incoming.set(n.id,0);outgoing.set(n.id,0)});

    for(const e of edges){
      const origem=nodes.find(n=>n.id===e.from);
      const destino=nodes.find(n=>n.id===e.to);
      if(!origem||!destino){
        edgeProblems.add(e.id);
        if(origem)addNodeProblem(origem.id,"Conexão aponta para um bloco inexistente.");
        if(destino)addNodeProblem(destino.id,"Conexão vem de um bloco inexistente.");
        continue;
      }
      incoming.set(e.to,(incoming.get(e.to)||0)+1);
      outgoing.set(e.from,(outgoing.get(e.from)||0)+1);
      if(origem.choices?.length||origem.type==="customer"&&origem.examples?.some(Boolean)){
        const handle=String(e.sourceHandle||e.label||"");
        if(handle!=="__default"&&!(origem.choices||[]).includes(handle)&&!(origem.type==="customer"&&(origem.examples||[]).includes(handle))){
          edgeProblems.add(e.id);
          addNodeProblem(origem.id,"Existe uma conexão ligada a uma opção que não existe mais.");
        }
      }
    }

    for(const n of nodes){
      if(n.type!=="start"&&(incoming.get(n.id)||0)===0)addNodeProblem(n.id,"Bloco sem entrada.");
      if(n.type!=="finish"&&(outgoing.get(n.id)||0)===0)addNodeProblem(n.id,"Bloco sem saída.");
      for(const choice of opcoesQueExigemConexao(n,edges)){
        const ok=edges.some(e=>e.from===n.id&&(e.sourceHandle===choice||e.label===choice));
        if(!ok)addNodeProblem(n.id,'Opção sem conexão: "'+choice+'".');
      }
      // Um mesmo conector pode levar a mais de um destino: não é conexão quebrada.
    }

    const starts=nodes.filter(n=>n.type==="start");
    if(starts.length!==1){
      starts.forEach(n=>addNodeProblem(n.id,"O fluxo deve possuir exatamente um bloco Início."));
    }
    const reachable=new Set<string>();
    const start=starts[0];
    if(start){
      const queue=[start.id];
      while(queue.length){
        const id=queue.shift()!;
        if(reachable.has(id))continue;
        reachable.add(id);
        for(const e of edges.filter(e=>e.from===id))if(byId[e.to])queue.push(e.to);
      }
      for(const n of nodes)if(!reachable.has(n.id))addNodeProblem(n.id,"Bloco não alcançável a partir do Início.");
    }

    return {
      nodeProblems,
      edgeProblems,
      totalNodes:Object.keys(nodeProblems).length,
      totalEdges:edgeProblems.size
    };
  },[nodes,edges,byId]);

  const tiposFiltrados=useMemo(()=>{
    const q=paletteSearch.trim().toLowerCase();
    if(!q)return tipos;
    return tipos.filter(t=>(t.label+" "+t.desc).toLowerCase().includes(q));
  },[paletteSearch]);

  function addNode(type:NodeType,preset?:string){
    const meta=tipos.find(t=>t.type===type);
    const canvas=canvasRef.current;
    const centerX=((canvas?.scrollLeft||0)+(canvas?.clientWidth||800)/2)/zoom;
    const centerY=((canvas?.scrollTop||0)+(canvas?.clientHeight||600)/2)/zoom;
    const n:FlowNode={
      id:idNovo(type),type,
      title:type==="customer"&&preset?"Mensagem possível do cliente":meta?.label||"Novo bloco",
      text:type==="ai"?"Digite a mensagem que a I.A. enviará.":type==="customer"?"Possíveis mensagens do cliente":"",
      examples:type==="customer"?(preset?[preset]:[]):undefined,
      instruction:type==="ai"?"":undefined,
      x:Math.max(20,centerX-130),y:Math.max(20,centerY-70),
      choices:type==="ai"||type==="condition"||type==="catalog"?[]:undefined
    };
    setNodes(v=>[...v,n]);
    setSelected(n.id);
  }

  function patchNode(patch:Partial<FlowNode>){
    if(!selected)return;
    // Renaming a menu option must preserve the connection of that option.
    // Only equal-length, unique lists provide an unambiguous positional rename.
    if(patch.choices&&selectedNode?.choices&&selectedNode.choices.length===patch.choices.length&&new Set(patch.choices).size===patch.choices.length){
      const anteriores=selectedNode.choices;
      setEdges(v=>v.map(e=>{
        if(e.from!==selected)return e;
        const indice=anteriores.indexOf(String(e.sourceHandle||e.label||""));
        if(indice<0)return e;
        const nova=patch.choices![indice];
        return {...e,sourceHandle:nova,label:e.label===anteriores[indice]?nova:e.label};
      }));
    }
    setNodes(v=>v.map(n=>n.id===selected?{...n,...patch}:n));
  }

  function duplicateNode(){
    if(!selectedNode)return;
    const n={...selectedNode,id:idNovo(selectedNode.type),title:selectedNode.title+" (cópia)",x:selectedNode.x+40,y:selectedNode.y+40};
    setNodes(v=>[...v,n]);
    setSelected(n.id);
  }

  async function removeNode(id:string){
    if(!await confirmarExclusao("Excluir este bloco e suas conexões?"))return;
    setNodes(v=>v.filter(n=>n.id!==id));
    setEdges(v=>v.filter(e=>e.from!==id&&e.to!==id));
    if(selected===id)setSelected(null);
    if(connecting?.from===id)setConnecting(null);
  }

  function completeConnection(target:string){
    if(!connecting||connecting.from===target){setConnecting(null);return}
    if(edges.some(e=>e.from===connecting.from&&e.to===target&&String(e.sourceHandle||"")===String(connecting.sourceHandle||""))){setConnecting(null);return}
    setEdges(v=>[...v,{id:idNovo("edge"),from:connecting.from,to:target,label:connecting.label,sourceHandle:connecting.sourceHandle}]);
    setConnecting(null);
  }

  function dragEnd(e:React.DragEvent,id:string){
    const rect=canvasRef.current?.getBoundingClientRect();
    if(!rect)return;
    const x=(e.clientX-rect.left+(canvasRef.current?.scrollLeft||0))/zoom-130;
    const y=(e.clientY-rect.top+(canvasRef.current?.scrollTop||0))/zoom-26;
    setNodes(v=>v.map(n=>n.id===id?{...n,x:Math.max(20,x),y:Math.max(20,y)}:n));
  }

  function clampZoom(v:number){return Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,Math.round(v*100)/100))}

  function zoomAt(next:number,clientX?:number,clientY?:number){
    const canvas=canvasRef.current;
    if(!canvas){setZoom(clampZoom(next));return}
    const z=clampZoom(next);
    const rect=canvas.getBoundingClientRect();
    const px=(clientX??(rect.left+rect.width/2))-rect.left;
    const py=(clientY??(rect.top+rect.height/2))-rect.top;
    const wx=(canvas.scrollLeft+px)/zoom;
    const wy=(canvas.scrollTop+py)/zoom;
    setZoom(z);
    requestAnimationFrame(()=>{
      canvas.scrollLeft=wx*z-px;
      canvas.scrollTop=wy*z-py;
    });
  }

  function handleWheel(e:WheelEvent<HTMLDivElement>){
    if(e.shiftKey)return;
    e.preventDefault();
    const factor=e.deltaY<0?1.08:.92;
    zoomAt(zoom*factor,e.clientX,e.clientY);
  }

  async function salvarConfigParcial(patch:Record<string,any>){
    if(!waConfig)return;
    const novo={...waConfig,...patch};
    const r=await fetch("/api/whatsapp/configuracao",{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(novo)
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setStatus(d.erro||"Não foi possível atualizar a automação.");return false}
    const atualizado=await fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(x=>x.json());
    setWaConfig(atualizado);
    setFollowups(Array.isArray(atualizado.followups_config)?atualizado.followups_config:[]);
    return true;
  }

  async function alternarFluxo(){
    if(!waConfig?.automacao_ativa){setStatus("Ative a Chave Geral no WhatsApp antes de ativar o Fluxo da IA.");return}
    const vaiAtivar=waConfig.fluxo_ia_ativo!==true;
    if(vaiAtivar&&(flowValidation.totalNodes>0||flowValidation.totalEdges>0)){
      setStatus("O Fluxo da IA não pode ser ativado enquanto houver blocos ou conexões sinalizados em vermelho.");
      return;
    }
    await salvarConfigParcial({fluxo_ia_ativo:vaiAtivar});
  }

  async function alternarFollowups(){
    if(!waConfig?.automacao_ativa||!waConfig?.fluxo_ia_ativo){
      setStatus("Ative a Chave Geral e o Fluxo da IA antes de ativar Follow-ups.");
      return;
    }
    await salvarConfigParcial({followups_ativos:waConfig.followups_ativos!==true});
  }

  function novoFollowup(){
    setFollowups(v=>[...v,{
      id:idNovo("followup"),
      contexto:"ORCAMENTO",
      horas:24,
      texto:"",
      ativo:true
    }]);
  }

  async function salvarFollowups(){
    setSalvandoFollowups(true);
    const limpos=followups
      .filter(f=>String(f.texto||"").trim()&&Number(f.horas)>0)
      .map(f=>({...f,horas:Math.max(1,Number(f.horas)),texto:String(f.texto).trim()}));
    const ok=await salvarConfigParcial({followups_config:limpos});
    setSalvandoFollowups(false);
    if(ok){setModalFollowups(false);setStatus("Follow-ups salvos. Permanecem sujeitos às chaves Chave Geral, Fluxo da IA e Follow-ups.");}
  }

  function fitFlow(){
    const canvas=canvasRef.current;
    if(!canvas||!nodes.length)return;
    const minX=Math.min(...nodes.map(n=>n.x));
    const minY=Math.min(...nodes.map(n=>n.y));
    const maxX=Math.max(...nodes.map(n=>n.x+270));
    const maxY=Math.max(...nodes.map(n=>n.y+190));
    const contentW=maxX-minX+120;
    const contentH=maxY-minY+120;
    const z=clampZoom(Math.min(canvas.clientWidth/contentW,canvas.clientHeight/contentH,.9));
    setZoom(z);
    requestAnimationFrame(()=>{
      canvas.scrollLeft=Math.max(0,(minX-60)*z);
      canvas.scrollTop=Math.max(0,(minY-60)*z);
    });
  }

  function centerSelected(){
    if(!selectedNode||!canvasRef.current)return;
    const canvas=canvasRef.current;
    canvas.scrollTo({
      left:Math.max(0,(selectedNode.x+130)*zoom-canvas.clientWidth/2),
      top:Math.max(0,(selectedNode.y+80)*zoom-canvas.clientHeight/2),
      behavior:"smooth"
    });
  }

  async function executar30Testes(){
    setTesting30(true);setTestReport(null);
    try{
      const r=await fetch("/api/whatsapp/fluxo/testes",{cache:"no-store"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Falha ao testar o rascunho");
      setTestReport(d);
      setStatus("30 cenários estruturais verificados no rascunho salvo do banco. A IA real permanece desativada.");
    }catch(error:any){setStatus(String(error?.message||error));}
    finally{setTesting30(false);}
  }

  async function homologarRoteadorDinamico(){
    setStatus("Validando rotas do fluxo publicado sem enviar mensagens...");
    try{
      const resposta=await fetch("/api/whatsapp/fluxo/testes/roteador-dinamico",{cache:"no-store"});
      const dados=await resposta.json().catch(()=>({}));
      if(!resposta.ok)throw new Error(dados.erro||"Falha na homologação.");
      const h=dados.homologacao;
      setStatus("Roteador dinâmico: "+h.aprovados+"/"+h.total+" rotas corretas; "+
        h.rejeicoesSeguras+"/"+h.totalRejeicoes+" rejeições seguras. "+
        (dados.aprovado?"Cenários estruturais APROVADOS.":"Existem falhas; NÃO ativar envios.")+
        " Nenhuma mensagem enviada.");
    }catch(e:any){setStatus("Homologação do roteador: "+String(e?.message||e));}
  }

  async function revisarPrazoEGatilhos(){
    try{
      setStatus("Analisando prazo de entrega e gatilhos no rascunho salvo...");
      const previewRes=await fetch("/api/whatsapp/fluxo/auditoria",{cache:"no-store"});
      const preview=await previewRes.json().catch(()=>({}));
      if(!previewRes.ok)throw new Error(preview.erro||"Não foi possível analisar o rascunho.");
      if(!preview.alteracoes?.length){setStatus("Prazo e gatilhos já revisados no rascunho. Fluxo publicado preservado.");return;}
      const resumo=preview.alteracoes.join("\\n");
      if(!window.confirm("Foram propostas "+preview.alteracoes.length+" correções:\\n\\n"+resumo+"\\n\\nAplicar SOMENTE AO RASCUNHO SALVO? Alterações abertas sem salvar serão descartadas ao recarregar. O fluxo publicado não será alterado.")){
        setStatus("Prévia concluída sem mudanças: "+preview.alteracoes.length+" alterações propostas.");return;
      }
      const resp=await fetch("/api/whatsapp/fluxo/auditoria",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({acao:"corrigir-rascunho",versao:preview.versao})
      });
      const result=await resp.json().catch(()=>({}));
      if(!resp.ok)throw new Error(result.erro||"Não foi possível atualizar o rascunho.");
      await carregar();
      setStatus("Rascunho revisado: "+result.alteracoes.length+" correções aplicadas. O fluxo publicado continua inalterado. Revise e teste antes de publicar.");
    }catch(error:any){setStatus("Auditoria: "+String(error?.message||error));}
  }

  async function analisarCorrecoes(){
    setRepairBusy(true);setRepairPreview(null);
    try{
      const r=await fetch("/api/whatsapp/fluxo/reparar",{cache:"no-store"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Falha ao analisar conexões.");
      setRepairPreview(d);
      setStatus(d.aplicavel?"Prévia das correções pronta. O fluxo ainda não foi alterado.":d.conectoresAntes===0&&(d.removidas||[]).length===0&&(d.pendentes||[]).length===0?"Nenhuma conexão precisa de correção no rascunho salvo.":"Há situações que exigem revisão manual; nada foi alterado.");
    }catch(error:any){setStatus(String(error?.message||error));}
    finally{setRepairBusy(false);}
  }

  async function revisarConversa(aplicar=false){
    setReviewingConversation(true);
    try{
      const r=await fetch('/api/whatsapp/fluxo/revisao-conversacional',aplicar?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'aplicar_publicar',versao:conversationalReview?.versao})}:{cache:'no-store'});
      const d=await r.json();if(!r.ok)throw Error(d.erro||'Não foi possível revisar o fluxo.');
      if(aplicar){await carregar();setConversationalReview(null);setStatus(`Revisão publicada com backup #${d.backup}: ${d.depois} blocos, ${d.conexoes} conexões. ${d.arquivados} blocos antigos preservados no backup. ${d.encaminhadas} atendimentos antigos encaminhados à equipe, sem envio de mensagens.`);}
      else setConversationalReview(d);
    }catch(e:any){setStatus(String(e?.message||e));}finally{setReviewingConversation(false);}
  }

  async function aplicarCorrecoes(){
    if(!repairPreview?.aplicavel)return;
    if(!window.confirm("Aplicar estas correções somente ao RASCUNHO SALVO? Uma cópia de segurança será registrada. Alterações locais ainda não salvas serão descartadas ao recarregar. O fluxo PUBLICADO e a Chave Geral NÃO serão alterados."))return;
    setRepairBusy(true);
    try{
      const r=await fetch("/api/whatsapp/fluxo/reparar",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({acao:"aplicar",versaoRascunho:repairPreview.versaoRascunho})
      });
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Falha ao aplicar as correções.");
      setRepairPreview(null);setTestReport(null);
      await carregar();
      setStatus("Rascunho corrigido: "+d.removidas+" conexões redundantes/inseguras removidas, backup salvo. Publicação e Chave Geral inalteradas.");
      await executar30Testes();
    }catch(error:any){setStatus(String(error?.message||error));}
    finally{setRepairBusy(false);}
  }

  async function testarIntegracaoSegura(tipo:"pdf"|"followups"|"integracao"|"concorrencia"){
    setIntegratedBusy(tipo);
    try{
      const r=await fetch("/api/whatsapp/fluxo/testes/"+tipo,{cache:"no-store"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Falha ao executar teste.");
      setIntegratedReports(v=>({...v,[tipo]:d}));
      setStatus("Teste "+tipo+" concluído em ambiente isolado; nenhuma ação comercial executada.");
    }catch(error:any){setStatus("Teste "+tipo+": "+String(error?.message||error));}
    finally{setIntegratedBusy(null);}
  }

  async function testarAutorizacao(){
    setAuthorizationRunning(true);setAuthorizationReport(null);
    try{
      const r=await fetch("/api/whatsapp/fluxo/testes/autorizacao",{cache:"no-store"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Falha ao testar autorização.");
      setAuthorizationReport(d);
      setStatus("Verificação de autorização concluída em memória, sem acionar a OpenAI.");
    }catch(error:any){setStatus(String(error?.message||error));}
    finally{setAuthorizationRunning(false);}
  }

  async function executarTesteSemantico(){
    if(!window.confirm("Executar 30 roteiros em uma chamada REAL e paga à OpenAI? O teste é isolado: não envia WhatsApp, não cria pedidos e não publica o fluxo."))return;
    setSemanticRunning(true);setSemanticReport(null);
    try{
      const r=await fetch("/api/whatsapp/fluxo/testes/semantica",{method:"POST",cache:"no-store"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Falha no teste semântico.");
      setSemanticReport(d);
      setStatus("Teste semântico concluído. Não houve escrita de pedidos nem envio de mensagens.");
    }catch(error:any){setStatus("OpenAI: "+String(error?.message||error));}
    finally{setSemanticRunning(false);}
  }

  async function executarTesteCatalogo(){
    setTestingCatalog(true);setCatalogReport(null);
    try{
      const r=await fetch("/api/whatsapp/fluxo/testes/catalogo",{cache:"no-store"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.erro||"Falha ao validar catálogo");
      setCatalogReport(d);
      setStatus("Catálogo real avaliado em modo somente leitura, sem criar pedidos, clientes ou PDFs.");
    }catch(error:any){setStatus(String(error?.message||error));}
    finally{setTestingCatalog(false);}
  }

  async function personalizarNomeNoRascunho(){
    if(!window.confirm("Adicionar {primeiro_nome} somente aos blocos de confirmação e aprovação de orçamento e reposição no RASCUNHO salvo? Mudanças não salvas no editor serão descartadas ao recarregar. O fluxo publicado não será alterado."))return;
    const r=await fetch("/api/whatsapp/fluxo/personalizar-nome",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({confirmacao:"PERSONALIZAR_NOME_NO_RASCUNHO"})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setStatus(d.erro||"Não foi possível personalizar os nomes.");return;}
    setStatus("Personalização aplicada a "+d.blocosAlterados+" blocos do rascunho. Revise as mensagens e publique apenas após aprovação.");
    window.location.reload();
  }
  async function salvar(){
    setSaving(true);setStatus("");
    const r=await fetch("/api/whatsapp/fluxo",{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({nome,rascunho:{version:24,nodes,edges}})
    });
    const d=await r.json().catch(()=>({}));
    setSaving(false);
    setStatus(r.ok?"Rascunho salvo. Nada foi publicado.":d.erro||"Não foi possível salvar.");
  }

  async function publicar(){
    if(flowValidation.totalNodes>0||flowValidation.totalEdges>0){
      setStatus("Corrija os blocos e conexões destacados em vermelho antes de publicar. Nenhuma conexão foi alterada automaticamente.");
      return;
    }
    await salvar();
    if(!window.confirm("PUBLICAR ESTE FLUXO? Esta ação deve ser feita somente quando você terminar todos os testes. A IA continua sujeita à Chave Geral e permanece desligada até ser ativada manualmente."))return;
    const r=await fetch("/api/whatsapp/fluxo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({acao:"publicar"})});
    const d=await r.json().catch(()=>({}));
    if(r.ok){setPublishedAt(d.publicado_em||new Date().toISOString());setStatus("Versão publicada por sua confirmação.");}
    else setStatus(d.erro||"Não foi possível publicar.");
  }


  function measurePorts(){
    const world=worldRef.current;
    if(!world)return;
    const wr=world.getBoundingClientRect();
    const next:Record<string,{x:number;y:number}>={};

    for(const [key,el] of Object.entries(sourceHandleRefs.current)){
      if(!el)continue;
      const r=el.getBoundingClientRect();
      next["s:"+key]={
        x:(r.left+r.width/2-wr.left)/zoom,
        y:(r.top+r.height/2-wr.top)/zoom
      };
    }

    for(const [key,el] of Object.entries(targetHandleRefs.current)){
      if(!el)continue;
      const r=el.getBoundingClientRect();
      next["t:"+key]={
        x:(r.left+r.width/2-wr.left)/zoom,
        y:(r.top+r.height/2-wr.top)/zoom
      };
    }

    setPortPositions(next);
  }

  useLayoutEffect(()=>{
    const id=requestAnimationFrame(measurePorts);
    return ()=>cancelAnimationFrame(id);
  },[nodes,edges,zoom,selected]);

  useEffect(()=>{
    const onResize=()=>measurePorts();
    window.addEventListener("resize",onResize);
    return ()=>window.removeEventListener("resize",onResize);
  },[zoom,nodes]);

  function addExample(){
    if(!selectedNode||selectedNode.type!=="customer")return;
    patchNode({examples:[...(selectedNode.examples||[]),""]});
  }


  function sourcePoint(n:FlowNode,e:FlowEdge){
    const handle=e.sourceHandle&&e.sourceHandle!=="__default"
      ? e.sourceHandle
      : "__default";
    const key=n.id+"::"+handle;
    return portPositions["s:"+key]||{x:n.x+260,y:n.y+70};
  }

  function targetPoint(n:FlowNode){
    return portPositions["t:"+n.id]||{x:n.x,y:n.y+70};
  }


  function outgoing(nodeId:string){
    return edges.filter(e=>e.from===nodeId);
  }

  function edgeForChoice(nodeId:string,choice:string){
    const list=outgoing(nodeId);
    return list.find(e=>e.sourceHandle===choice)
      || list.find(e=>String(e.label||"")===choice)
      || list.find(e=>String(e.label||"").toLowerCase()===choice.toLowerCase())
      || null;
  }

  function addSimMessage(role:SimMessage["role"],text:string,nodeId?:string){
    setSimMessages(v=>[...v,{id:idNovo("sim"),role,text,nodeId}]);
  }

  function systemTextForNode(n:FlowNode){
    if(n.type==="label")return "AÇÃO DO SISTEMA: aplicar etiqueta “"+n.title+"”.";
    if(n.type==="pdf")return "AÇÃO DO SISTEMA: "+(n.text||"Gerar orçamento PDF.");
    if(n.type==="payment")return "AÇÃO DO SISTEMA: "+(n.text||"Validar pagamento.");
    if(n.type==="human")return "AÇÃO DO SISTEMA: encaminhar para atendimento humanizado.\n"+(n.text||"");
    if(n.type==="collect")return "COLETA DE DADOS: "+(n.text||"");
    if(n.type==="finish")return "FLUXO FINALIZADO: "+(n.text||n.title);
    return n.text||n.title;
  }

  function advanceSimulator(startId:string|null,guard=0){
    if(!startId||guard>30)return;
    const n=byId[startId] as FlowNode|undefined;
    if(!n){addSimMessage("system","Bloco não encontrado no rascunho: "+startId);return}
    setSimNodeId(n.id);
    setSimHistory(v=>[...v,n.id]);

    if(n.type==="start"){
      const next=outgoing(n.id)[0]?.to;
      if(next)advanceSimulator(next,guard+1);
      return;
    }

    if(n.type==="customer"){
      // Aguarda o usuário digitar uma mensagem.
      return;
    }

    if(n.type==="ai"||n.type==="condition"||n.type==="catalog"){
      if(n.type==="ai")addSimMessage("ai",n.text||n.title,n.id);
      else if(n.type==="catalog")addSimMessage("system","CATÁLOGO: "+(n.text||n.title),n.id);
      else addSimMessage("system","DECISÃO INTERNA (o cliente não vê): "+(n.text||n.title),n.id);

      if(!n.choices?.length){
        const next=outgoing(n.id)[0]?.to;
        if(next)window.setTimeout(()=>advanceSimulator(next,guard+1),120);
      }
      return;
    }

    addSimMessage("system",systemTextForNode(n),n.id);
    const outs=outgoing(n.id);
    if(outs.length===1){
      window.setTimeout(()=>advanceSimulator(outs[0].to,guard+1),120);
    }
  }

  function startSimulator(){
    setSimMessages([]);
    setSimHistory([]);
    setSimInput("");
    setSimOpen(true);
    const start=nodes.find(n=>n.type==="start")||nodes[0];
    window.setTimeout(()=>advanceSimulator(start?.id||null),0);
  }

  function resetSimulator(){
    setSimMessages([]);
    setSimHistory([]);
    setSimInput("");
    const start=nodes.find(n=>n.type==="start")||nodes[0];
    setSimNodeId(null);
    window.setTimeout(()=>advanceSimulator(start?.id||null),0);
  }

  function sendSimCustomer(){
    const text=simInput.trim();
    if(!text||!simNodeId)return;
    const n=byId[simNodeId] as FlowNode|undefined;
    if(!n||!(n.type==="customer"||n.type==="ai"))return;
    addSimMessage("customer",text,n.id);
    setSimInput("");

    const outs=outgoing(n.id);
    if(!outs.length){
      addSimMessage("system","Este bloco não possui saída conectada.");
      return;
    }

    const norm=(s:string)=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    const nt=norm(text);

    let edge:FlowEdge|undefined;

    if(n.type==="customer"&&n.examples?.some(Boolean)){
      const matched=n.examples.find(ex=>ex&&norm(ex)===nt)||n.examples.find(ex=>ex&&nt.includes(norm(ex)));
      if(matched)edge=edgeForChoice(n.id,matched)||undefined;
      if(!edge){const defaults=outs.filter(e=>!e.sourceHandle||e.sourceHandle==="__default");if(defaults.length===1)edge=defaults[0];}
      if(!edge){addSimMessage("system","Entrada livre sem conexão padrão única. Os exemplos não são respostas obrigatórias.");return;}
    }else if(n.type==="ai"&&n.choices?.length){
      const result=resolverEscolhaPublicada(n,outs,text);
      if(result.status!=="ESCOLHIDA"){addSimMessage("system","A resposta deve corresponder a uma única opção da última pergunta. Número e texto precisam indicar a mesma opção. Resultado: "+result.status);return;}
      edge=result.edge;
    }else if(outs.length>1){
      const candidates=outs.filter(e=>{
        const k=norm(e.sourceHandle||e.label||"");
        return k&&k===nt;
      });
      if(candidates.length===1)edge=candidates[0];
    }else edge=outs[0];
    if(!edge){addSimMessage("system","Nenhuma conexão única foi encontrada para essa resposta.");return;}
    const chosenEdge=edge;
    const matching=outs.filter(e=>e.sourceHandle===chosenEdge.sourceHandle);
    if(matching.length>1){addSimMessage("system","Este conector tem "+matching.length+" destinos. O simulador não escolherá o primeiro automaticamente. Defina se os destinos são alternativos, sequenciais ou paralelos antes de validar a conversa.");return;}
    advanceSimulator(chosenEdge.to);
  }

  function chooseSim(choice:string){
    if(!simNodeId)return;
    const n=byId[simNodeId] as FlowNode|undefined;
    if(!n)return;

    if(n.type==="ai")addSimMessage("customer",choice,n.id);
    else addSimMessage("system","ESCOLHA: "+choice,n.id);

    const edge=edgeForChoice(n.id,choice);
    if(!edge){
      addSimMessage("system","A opção “"+choice+"” ainda não está conectada a outro bloco.");
      return;
    }
    const matching=outgoing(n.id).filter(e=>e.sourceHandle===edge.sourceHandle);
    if(matching.length>1){addSimMessage("system","Esta opção possui "+matching.length+" destinos. A escolha automática foi bloqueada para evitar um resultado enganoso. Configure a regra de execução.");return;}
    advanceSimulator(edge.to);
  }

  const simNode=simNodeId?(byId[simNodeId] as FlowNode|undefined):undefined;

  return <AppShell title="Fluxo da IA">
    <main className={"flow-page"+(areaExpandida?" flow-area-expanded":"")}>
      <div className="flow-topbar">
        <div>
          <a href="/whatsapp" className="flow-back">← Voltar para What's App</a>
          <h1>Editor Visual de Fluxo da IA</h1>
          <p>Monte, edite, conecte e teste a jornada antes de publicar para o atendimento real.</p>
        </div>
        <div className="flow-top-actions">
          <button className="button-secondary" onClick={alternarFluxo} disabled={!waConfig?.automacao_ativa} data-ui-action="neutral">
            Fluxo: {waConfig?.fluxo_ia_ativo?"Ativado":"Desativado"}
          </button>
          <button className="button-secondary" onClick={alternarFollowups} disabled={!waConfig?.automacao_ativa||!waConfig?.fluxo_ia_ativo} data-ui-action="neutral">
            Follow-ups: {waConfig?.followups_ativos?"Ativados":"Desativados"}
          </button>
          <button className="button-secondary" onClick={()=>setModalFollowups(true)} title={"Editar Follow-ups"} data-ui-action="neutral">Follow-ups</button>
          <button className="button-secondary" onClick={startSimulator} data-ui-action="neutral">▶ Testar fluxo</button>
          <button className="button-secondary" onClick={salvar} disabled={saving} data-ui-action="neutral">{saving?"Salvando...":"Salvar rascunho"}</button>
          <button className="primary flow-publish" onClick={publicar} data-ui-action="neutral">Publicar</button>
        </div>
      </div>

      <details style={{marginBottom:12,border:"1px solid #e2e8f0",borderRadius:10,padding:"8px 12px"}}>
        <summary style={{cursor:"pointer",fontSize:13,fontWeight:600}}>Testes e manutenção</summary>
        <p style={{fontSize:12,margin:"8px 0",color:"#64748b"}}>Validações técnicas sem envio de mensagens. Os testes com IA usam a OpenAI. As ferramentas de manutenção abaixo podem alterar o rascunho; revise antes de publicar.</p>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
          <button className="button-secondary" onClick={()=>revisarConversa()} disabled={reviewingConversation} title={"Revisão completa da conversa"} data-ui-action="neutral">Revisar conversa</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={executar30Testes} disabled={testing30} data-ui-action="neutral">{testing30?"Verificando...":"30 cenários"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={homologarRoteadorDinamico} data-ui-action="neutral">Roteamento da IA</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={executarTesteCatalogo} disabled={testingCatalog} data-ui-action="neutral">{testingCatalog?"Validando...":"Catálogo"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={analisarCorrecoes} disabled={repairBusy} data-ui-action="neutral">{repairBusy?"Analisando...":"Conexões"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={revisarPrazoEGatilhos} data-ui-action="neutral">Prazo e gatilhos</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={()=>testarIntegracaoSegura("pdf")} disabled={Boolean(integratedBusy)} data-ui-action="neutral">{integratedBusy==="pdf"?"Gerando PDF...":"PDF fictício"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={()=>testarIntegracaoSegura("followups")} disabled={Boolean(integratedBusy)} data-ui-action="neutral">{integratedBusy==="followups"?"Testando...":"Follow-ups 24h/72h"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={()=>testarIntegracaoSegura("concorrencia")} disabled={Boolean(integratedBusy)} data-ui-action="neutral">{integratedBusy==="concorrencia"?"Testando conexões...":"Concorrência"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={()=>testarIntegracaoSegura("integracao")} disabled={Boolean(integratedBusy)} data-ui-action="neutral">{integratedBusy==="integracao"?"Validando...":"IA → ERP → PDF"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={testarAutorizacao} disabled={authorizationRunning} data-ui-action="neutral">{authorizationRunning?"Testando...":"Confirmações"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={executarTesteSemantico} disabled={semanticRunning} data-ui-action="neutral">{semanticRunning?"Consultando OpenAI...":"30 diálogos com IA"}</button>
          <button style={{fontSize:12,padding:"6px 10px"}} className="button-secondary" onClick={personalizarNomeNoRascunho} data-ui-action="neutral">Nome no rascunho</button>
        </div>
      </details>

      {status?<div className="flow-status">{status}</div>:null}
      {conversationalReview?<section className="flow-status">
        <strong>Revisão de todos os blocos e conexões</strong>
        <p>{conversationalReview.antes.blocos} blocos / {conversationalReview.antes.conexoes} conexões analisados. Proposta: {conversationalReview.depois.blocos} blocos / {conversationalReview.depois.conexoes} conexões, {conversationalReview.depois.opcoes} opções testadas.</p>
        {conversationalReview.alteracoes.map((t:string)=><p key={t}>{t}</p>)}
        {conversationalReview.depois.problemas.map((t:string)=><p key={t}>{t}</p>)}
        <p>Blocos antigos ficam preservados em backup. Pedidos, pagamentos e mensagens permanecem no histórico. Etapas antigas sem continuação passam para conferência humana.</p>
        <button className="primary" disabled={reviewingConversation||conversationalReview.depois.problemas.length>0} onClick={()=>revisarConversa(true)} title={"Aplicar revisão e publicar com backup"} data-ui-action="neutral">Revisar e publicar</button>
      </section>:null}
      {repairPreview?<section className="flow-status" style={{marginBottom:12,background:"#f8fafc",color:"#172554"}}>
        <strong>Prévia de correção dos 4 conectores — rascunho salvo</strong>
        <p>{repairPreview.conectoresAntes} saídas múltiplas antes · {repairPreview.conectoresDepois} após · {(repairPreview.removidas||[]).length} conexões a remover.</p>
        {(repairPreview.diagnosticos||[]).map((m:string,i:number)=><p key={i}>✓ {m}</p>)}
        {(repairPreview.pendentes||[]).map((m:string,i:number)=><p key={i}>⚠ {m}</p>)}
        <p><small>Nenhum nó, mensagem ou versão publicada será alterado. Cópia de segurança automática antes da gravação.</small></p>
        <button className="button-secondary" onClick={aplicarCorrecoes} disabled={!repairPreview.aplicavel||repairBusy} title={"Aplicar correções ao rascunho com backup"} data-ui-action="neutral">Corrigir rascunho</button>
      </section>:null}
      {(["pdf","followups","integracao","concorrencia"] as const).map(tipo=>{
        const d=integratedReports[tipo];
        if(!d)return null;
        const titulo=tipo==="pdf"?"PDF do orçamento com dados fictícios":tipo==="followups"?"Follow-ups de 24h e 72h":tipo==="concorrencia"?"Concorrência real em duas sessões PostgreSQL":"Integração segura com catálogo e PDF";
        return <section key={tipo} className="flow-status" style={{marginBottom:12,background:"#f8fafc",color:"#172554",maxHeight:380,overflow:"auto"}}>
          <strong>{titulo}</strong>
          <p>{d.aprovados}/{d.total} cenários aprovados. Nenhuma mensagem enviada ou pedido gravado.</p>
          {(d.testes||d.casos||[]).map((c:any,i:number)=><p key={i} style={{margin:"4px 0"}}>{(c.passou??c.aprovado)?"✓":"⚠"} {c.nome} {(c.esperado!==undefined&&tipo==="followups")?" — esperado "+(c.esperado||"nenhum")+", encontrado "+(c.obtido||"nenhum"):""}</p>)}
          {tipo==="pdf"?<p><a href="/api/whatsapp/fluxo/testes/pdf?formato=png" target="_blank" rel="noreferrer">Abrir prévia PNG</a> · <a href="/api/whatsapp/fluxo/testes/pdf?formato=pdf" target="_blank" rel="noreferrer">Abrir PDF de teste</a></p>:null}
          <p><small>{d.aviso||d.observacao}</small></p>
        </section>;
      })}
      {authorizationReport?<section className="flow-status" style={{marginBottom:12,background:"#f8fafc",color:"#172554"}}>
        <strong>Autorização contextual — teste em memória</strong>
        <p>{authorizationReport.aprovados}/{authorizationReport.total} verificações aprovadas. Sem chamadas à OpenAI ou escrita no banco.</p>
        {(authorizationReport.casos||[]).map((c:any)=><p key={c.numero} style={{margin:"4px 0"}}>{c.aprovado?"✓":"⚠"} {c.nome} — {c.obtido?"PERMITIU":"BLOQUEOU"} (esperado {c.esperado?"PERMITIR":"BLOQUEAR"})</p>)}
      </section>:null}
      {semanticReport?<section className="flow-status" style={{marginBottom:12,background:"#f8fafc",color:"#172554",maxHeight:420,overflow:"auto"}}>
        <strong>OpenAI real — testes semânticos isolados</strong>
        <p>{semanticReport.roteirosAprovados}/{semanticReport.roteiros} roteiros e {semanticReport.turnosAprovados}/{semanticReport.turnosEsperados} mensagens aprovadas; {semanticReport.turnosRespondidos} retornadas pelo modelo.</p>
        <p><small>{semanticReport.aviso}</small></p>
        {(semanticReport.casos||[]).map((c:any)=><details key={c.numero} style={{padding:"5px 0",borderBottom:"1px solid #cbd5e1"}}>
          <summary>{c.aprovado?"✓":"⚠"} {c.nome}</summary>
          {(c.turnos||[]).map((t:any)=><p key={t.id} style={{margin:"4px 0"}}>{t.aprovado?"✓":"⚠"} {t.fala} — esperado {t.esperado}, OpenAI {t.obtido||"SEM RESPOSTA"}</p>)}
        </details>)}
      </section>:null}
      {catalogReport?<section className="flow-status" style={{marginBottom:12,background:"#f8fafc",color:"#172554",maxHeight:360,overflow:"auto"}}>
        <strong>Validação do catálogo real — somente leitura</strong>
        <p>{catalogReport.aprovados}/{catalogReport.total} testes aprovados · {catalogReport.produtosAtivos||0} produtos ativos · {catalogReport.falhas||0} falhas.</p>
        <p><small>{catalogReport.limitacao}</small></p>
        {(catalogReport.casos||[]).map((c:any)=><p key={c.numero} style={{margin:"5px 0"}}>{c.resultado==="APROVADO"?"✓":"⚠"} {c.numero}. {c.nome} — {c.obtido}, esperado {c.esperado}{c.motivos?.length?" ("+c.motivos.join(", ")+")":""}</p>)}
      </section>:null}
      {testReport?<section className="flow-status" style={{marginBottom:12,maxHeight:320,overflow:"auto",background:"#f8fafc",color:"#172554"}}>
        <strong>Relatório de 30 cenários — rascunho salvo</strong>
        <p>{testReport.summary?.estruturais||0} saídas exatas verificadas · {testReport.summary?.saidasMultiplasReais||0} conectores com vários destinos · {testReport.summary?.ambiguos||0} frases em vários blocos · {testReport.summary?.inconclusivos||0} inconclusivos · {testReport.summary?.semConexao||0} sem saída individual · {testReport.summary?.problemas||0} problemas de grafo.</p>
        <p><small>Teste sem WhatsApp, OpenAI ou publicação. Não comprova interpretação semântica da OpenAI.</small></p>
        {testReport.diagnosticoDecisao?<div style={{padding:10,border:"1px solid #cbd5e1",borderRadius:8,marginBottom:10}}>
          <strong>Teste de intenção e segurança (motor isolado)</strong>
          <p>{testReport.diagnosticoDecisao.aprovados}/{testReport.diagnosticoDecisao.total} intenções esperadas · {testReport.diagnosticoDecisao.revisar} para revisar</p>
          <p>Bloqueia orçamento incompleto: {testReport.diagnosticoDecisao.testeBloqueioIncompleto?"SIM":"FALHOU"} · Permite orçamento completo e confirmado: {testReport.diagnosticoDecisao.testePermissaoCompleta?"SIM":"FALHOU"}</p>
          <p><small>Este motor está apenas em testes. O atendimento real continua inalterado.</small></p>
          {(testReport.diagnosticoDecisao.cenarios||[]).filter((c:any)=>c.resultado!=="APROVADO").map((c:any)=><p key={c.numero}>⚠ {c.numero}. {c.mensagem} — esperado {c.esperado}; identificado {c.identificado}</p>)}
        </div>:null}
        {testReport.conversasCompletas?<div style={{padding:10,border:"1px solid #cbd5e1",borderRadius:8,marginBottom:10}}>
          <strong>30 diálogos de múltiplas mensagens (contexto simulado)</strong>
          <p>{testReport.conversasCompletas.aprovados}/{testReport.conversasCompletas.total} roteiros aprovados · {testReport.conversasCompletas.turnos} mensagens avaliadas · {testReport.conversasCompletas.revisar} para revisar.</p>
          <p><small>{testReport.conversasCompletas.limitacoes}</small></p>
          {(testReport.conversasCompletas.casos||[]).map((c:any)=><details key={c.numero} style={{borderBottom:"1px solid #e2e8f0",padding:"5px 0"}}>
            <summary>{c.resultado==="APROVADO"?"✓":"⚠"} {c.nome} — {c.resultado}</summary>
            {(c.turnos||[]).map((t:any)=><p key={t.numero} style={{margin:"4px 0",paddingLeft:10}}>{t.numero}. {t.mensagem} → {t.identificado} · {t.acao} {t.passou?"✓":"⚠"}</p>)}
          </details>)}
        </div>:null}
        {(testReport.riscos||[]).length>0?<div style={{padding:10,background:"#fff7ed",border:"1px solid #fed7aa",borderRadius:8,marginBottom:10}}>
          <strong>Riscos que exigem validação antes da ativação</strong>
          <p><small>O diagnóstico não modifica conexões. Priorize os itens abaixo antes de publicar.</small></p>
          {(testReport.riscos||[]).map((x:any,i:number)=><p key={i} style={{margin:"6px 0"}}><strong>{x.nivel}</strong> — {x.bloco}: {x.motivo}</p>)}
        </div>:null}
        {(testReport.planoConectores||[]).length>0?<div style={{padding:10,border:"1px solid #cbd5e1",borderRadius:8,marginBottom:10}}>
          <strong>Propostas de correção dos conectores — aguardando validação</strong>
          <p><small>Nenhuma conexão, bloco ou rascunho foi modificado.</small></p>
          {(testReport.planoConectores||[]).map((p:any,i:number)=><p key={i}><strong>{p.prioridade} — {p.bloco}:</strong> {p.proposta}</p>)}
        </div>:null}
        {(testReport.saidasMultiplas||[]).length>0?<p><strong>Saídas com mais de um destino:</strong> {(testReport.saidasMultiplas||[]).map((x:any)=>x.bloco+" / "+x.saida+" → "+x.destinos.join(", ")).join(" | ")}</p>:null}
        {(testReport.saidasSemConexao||[]).length>0?<p><strong>Opções sem conexão:</strong> {(testReport.saidasSemConexao||[]).slice(0,20).map((x:any)=>x.bloco+" / "+x.saida).join(" | ")}</p>:null}
        <div style={{display:"grid",gap:4}}>{(testReport.cenarios||[]).map((t:any)=><div key={t.numero} style={{padding:"4px 8px",borderBottom:"1px solid #e2e8f0"}}><b>{t.numero}. {t.resultado}</b> — {t.mensagem} <small>({t.detalhe})</small></div>)}</div>
      </section>:null}
      {flowValidation.totalNodes||flowValidation.totalEdges?<div className="flow-validation-alert">
        <strong>⚠ Fluxo com pendências</strong>
        <span>{flowValidation.totalNodes} bloco(s) e {flowValidation.totalEdges} conexão(ões) precisam de atenção. Eles estão destacados em vermelho. O sistema não altera nenhuma conexão automaticamente.</span>
      </div>:<div className="flow-validation-ok">✓ Estrutura do fluxo sem conexões quebradas detectadas.</div>}

      <div className="flow-editor">
        <aside className="flow-palette">
          <div className="flow-palette-head">
            <strong>Adicionar nós</strong>
            <small>Clique em um bloco para adicioná-lo ao centro da tela</small>
          </div>
          <input className="flow-search" value={paletteSearch} onChange={e=>setPaletteSearch(e.target.value)} placeholder="Buscar blocos..."/>
          <div className="flow-palette-list">
            {tiposFiltrados.map(t=><button key={t.type} onClick={()=>addNode(t.type)} title={t.desc} data-ui-action="add">
              <span className="flow-palette-icon" style={{background:cores[t.type]+"16",color:cores[t.type]}}>{t.icon}</span>
              <span><b>{t.label}</b></span>
              <em>＋</em>
            </button>)}
          </div>

          <div className="flow-presets">
            <button className="flow-presets-toggle" onClick={()=>setShowPresets(v=>!v)} >
              <span>Mensagens possíveis do cliente</span><b>{showPresets?"−":"+"}</b>
            </button>
            {showPresets?<div className="flow-presets-list">
              {customerPresets.map(msg=><button key={msg} onClick={()=>addNode("customer",msg)} title="Adicionar como bloco de cliente" data-ui-action="neutral">＋ {msg}</button>)}
            </div>:null}
          </div>

          <div className="flow-version">
            <b>Versão publicada</b>
            <span>{publishedAt?new Date(publishedAt).toLocaleString("pt-BR"):"Ainda não publicada"}</span>
            <small>Salvar rascunho não publica o fluxo.</small>
          </div>
        </aside>

        <section className="flow-canvas-wrap">
          <div className="flow-canvas-toolbar">
            <div className="flow-canvas-help">
              <strong>{connecting?"Conectando "+(connecting.label?"“"+connecting.label+"”":"bloco")+" — clique na entrada verde do destino":"Arraste os blocos para organizar"}</strong>
              <span>Scroll do mouse = zoom · Shift + scroll = mover horizontalmente</span>
            </div>
            <div className="flow-zoom-controls">
              <button type="button" className="flow-fit" aria-pressed={areaExpandida} onClick={()=>setAreaExpandida(v=>!v)} title={"Sair da área ampliada"} data-ui-action="neutral">{areaExpandida?"Reduzir área":"Ampliar área"}</button>
              <button title="Diminuir zoom" onClick={()=>zoomAt(zoom-.1)} data-ui-icon="true" data-ui-action="neutral">−</button>
              <b>{Math.round(zoom*100)}%</b>
              <button title="Aumentar zoom" onClick={()=>zoomAt(zoom+.1)} data-ui-icon="true" data-ui-action="neutral">＋</button>
              <button className="flow-fit" title="Enquadrar todo o fluxo" onClick={fitFlow} data-ui-action="neutral">Enquadrar</button>
              {selectedNode?<button className="flow-fit" title="Centralizar bloco selecionado" onClick={centerSelected} data-ui-action="neutral">Centralizar</button>:null}
            </div>
          </div>

          <div ref={canvasRef} className="flow-canvas" onWheel={handleWheel}>
            <div className="flow-world-shell" style={{width:WORLD_WIDTH*zoom,height:WORLD_HEIGHT*zoom}}>
              <div ref={worldRef} className="flow-world" style={{width:WORLD_WIDTH,height:WORLD_HEIGHT,transform:"scale("+zoom+")"}}>
                <svg className="flow-lines" width={WORLD_WIDTH} height={WORLD_HEIGHT}>
                  <defs>
                    <marker id="flowArrow" markerWidth="9" markerHeight="9" refX="7" refY="3" orient="auto">
                      <path d="M0,0 L0,6 L8,3 z" fill="#475569"/>
                    </marker>
                  </defs>
                  {edges.map(e=>{
                    const a=byId[e.from],b=byId[e.to]; if(!a||!b)return null;
                    const sp=sourcePoint(a,e),tp=targetPoint(b);
                    const x1=sp.x,y1=sp.y,x2=tp.x,y2=tp.y;
                    const horizontalDistance=Math.abs(x2-x1);
                    const escape=Math.max(70,Math.min(180,horizontalDistance*.35));
                    // A saída sempre deixa o handle vermelho pela direita.
                    // A chegada sempre entra no handle verde pela esquerda.
                    // Isso evita que conexões de retorno atravessem o próprio card.
                    const c1=x1+escape;
                    const c2=x2-escape;
                    return <g key={e.id}>
                      <path d={"M "+x1+" "+y1+" C "+c1+" "+y1+", "+c2+" "+y2+", "+x2+" "+y2} fill="none" stroke={flowValidation.edgeProblems.has(e.id)?"#dc2626":"#475569"} strokeWidth={flowValidation.edgeProblems.has(e.id)?3:2} markerEnd="url(#flowArrow)"/>

                    </g>
                  })}
                </svg>

                {nodes.map(n=><article
                  key={n.id}
                  className={"flow-node "+(selected===n.id?"selected ":"")+(flowValidation.nodeProblems[n.id]?.length?"flow-node-invalid ":"")+"type-"+n.type}
                  style={{left:n.x,top:n.y,borderTopColor:flowValidation.nodeProblems[n.id]?.length?"#dc2626":cores[n.type]}}
                  title={flowValidation.nodeProblems[n.id]?.join("\n")||""}
                  draggable
                  onDragEnd={e=>dragEnd(e,n.id)}
                  onDoubleClick={()=>setSelected(n.id)}
                  onClick={()=>setSelected(n.id)}
                >
                  <button ref={el=>{targetHandleRefs.current[n.id]=el}} className="flow-port input" title="Usar como destino" onClick={e=>{e.stopPropagation();completeConnection(n.id)}}/>
                  <div className="flow-node-head">
                    <span style={{background:cores[n.type]+"16",color:cores[n.type]}}>{tipos.find(t=>t.type===n.type)?.icon||"▶"}</span>
                    <div><b>{n.title}</b><small>{n.type==="ai"?(n.choices?.length?"Pergunta com opções — aguarda o cliente":"Mensagem ao cliente — aguarda resposta"):n.type==="customer"?"Resposta livre — exemplos, não botões":n.type==="condition"?"Decisão interna — não enviada":tipos.find(t=>t.type===n.type)?.label||n.type}</small></div>
                    <button onClick={e=>{e.stopPropagation();removeNode(n.id)}} title="Excluir bloco" data-ui-icon="true" data-ui-action="delete">×</button>
                  </div>
                  {flowValidation.nodeProblems[n.id]?.length?<div className="flow-node-problem">⚠ {flowValidation.nodeProblems[n.id][0]}</div>:null}
                  {n.text?<div className="flow-node-text">{n.text}</div>:null}
                  
                  {n.type==="customer"&&n.examples?.some(Boolean)?<div className="flow-node-choices">{[...new Set(n.examples.filter(Boolean))].map((msg,i)=><div className="flow-choice-row" key={n.id+"-message-"+i}>
                    <input className="flow-choice-label" value={msg} readOnly tabIndex={-1} aria-label={msg}/>
                    <button ref={el=>{sourceHandleRefs.current[n.id+"::"+msg]=el}} className={"flow-choice-port "+(connecting?.from===n.id&&connecting?.sourceHandle===msg?"active":"")} title={"Criar uma ou mais saídas para: "+msg} onClick={e=>{e.stopPropagation();setConnecting(connecting?.from===n.id&&connecting?.sourceHandle===msg?null:{from:n.id,label:msg,sourceHandle:msg})}}/>
                  </div>)}</div>:null}
                  {n.choices?.length?<div className="flow-node-choices">{n.choices.map((c,i)=><div className="flow-choice-row" key={n.id+"-choice-"+i}>
                    <input
                      className="flow-choice-label"
                      value={c}
                      readOnly
                      tabIndex={-1}
                      translate="no"
                      aria-label={c}
                    />
                    <button
                      ref={el=>{sourceHandleRefs.current[n.id+"::"+c]=el}}
                      className={"flow-choice-port "+(connecting?.from===n.id&&connecting?.sourceHandle===c?"active":"")}
                      title={"Conectar a opção: "+c}
                      onClick={e=>{
                        e.stopPropagation();
                        setConnecting(connecting?.from===n.id&&connecting?.sourceHandle===c?null:{from:n.id,label:c,sourceHandle:c});
                      }}
                    />
                  </div>)}</div>:null}
                  {!n.choices?.length&&(!(n.type==="customer"&&n.examples?.some(Boolean))||edges.some(e=>e.from===n.id&&(!e.sourceHandle||e.sourceHandle==="__default")))?<button
                    ref={el=>{sourceHandleRefs.current[n.id+"::__default"]=el}}
                    className={"flow-port output "+(connecting?.from===n.id&&connecting?.sourceHandle==="__default"?"active":"")}
                    title="Criar conexão"
                    onClick={e=>{e.stopPropagation();setConnecting(connecting?.from===n.id&&connecting?.sourceHandle==="__default"?null:{from:n.id,sourceHandle:"__default"})}}
                  />:null}
                </article>)}
              </div>
            </div>
          </div>
        </section>

        <aside className="flow-inspector">
          <div className="flow-inspector-head">
            <h3>Configurações</h3>
            {selectedNode?<button onClick={duplicateNode} data-ui-action="add">Duplicar</button>:null}
          </div>
          {selectedNode?<div className="flow-fields">
            <label>Tipo<input value={tipos.find(t=>t.type===selectedNode.type)?.label||selectedNode.type} readOnly/></label>
            <label>Título<input value={selectedNode.title} onChange={e=>patchNode({title:e.target.value})}/></label>
            <label>{selectedNode.type==="ai"?"Mensagem enviada ao cliente":"Descrição interna do bloco"}<textarea rows={7} value={selectedNode.text} onChange={e=>patchNode({text:e.target.value})}/></label>

            {selectedNode.type==="ai"?<label>Interpretação / Instrução da I.A. <small>Uso interno — o cliente não vê este conteúdo.</small><textarea rows={7} value={selectedNode.instruction||""} onChange={e=>patchNode({instruction:e.target.value})} placeholder="Explique o que a I.A. deve analisar, considerar e fazer antes de responder."/></label>:null}

            {selectedNode.type==="customer"?<div className="flow-examples-editor">
              <div className="flow-field-title"><span>Possíveis mensagens do cliente</span><button onClick={addExample} data-ui-action="add">＋ Adicionar</button></div>
              {(selectedNode.examples||[]).map((ex,i)=><div className="flow-example-row" key={i}>
                <textarea rows={2} value={ex} placeholder="Ex.: Quero 30 camisas" onChange={e=>{
                  const arr=[...(selectedNode.examples||[])];arr[i]=e.target.value;patchNode({examples:arr});
                }}/>
                <button title="Remover" onClick={async()=>{
                  if(!await confirmarExclusao("Excluir este exemplo do bloco?"))return;
                  patchNode({examples:(selectedNode.examples||[]).filter((_,idx)=>idx!==i)});
                }} data-ui-icon="true" data-ui-action="delete">×</button>
              </div>)}
              <small>Cada mensagem tem seu próprio conector de saída. Você pode ligar o mesmo conector a vários blocos.</small>
              {!selectedNode.examples?.length?<small>Adicione frases reais que o cliente pode escrever. A IA usará essas frases como exemplos de intenção.</small>:null}
              <div className="flow-preset-picker">
                <span>Adicionar exemplo rápido:</span>
                <select defaultValue="" onChange={e=>{
                  if(!e.target.value)return;
                  patchNode({examples:[...(selectedNode.examples||[]),e.target.value]});
                  e.target.value="";
                }}>
                  <option value="">Selecione...</option>
                  {customerPresets.map(x=><option key={x} value={x}>{x}</option>)}
                </select>
              </div>
            </div>:null}

            {(selectedNode.type==="ai"||selectedNode.type==="condition"||selectedNode.type==="catalog")?<label>Botões / opções <small>Uma opção por linha. Cada opção pode ter várias conexões de saída.</small><textarea rows={5} value={(selectedNode.choices||[]).join("\n")} onChange={e=>patchNode({choices:e.target.value.split("\n").map(x=>x.trim()).filter(Boolean)})}/></label>:null}

            <div className="flow-position"><span>X: {Math.round(selectedNode.x)}</span><span>Y: {Math.round(selectedNode.y)}</span></div>
            <button className="danger-link" onClick={()=>removeNode(selectedNode.id)} data-ui-action="delete">Excluir bloco</button>
          </div>:<p className="muted">Selecione um bloco no fluxo para editar mensagens, opções e caminhos.</p>}

          <hr/>
          <h3>Conexões</h3>
          {selectedNode&&edges.filter(e=>e.from===selectedNode.id||e.to===selectedNode.id).length===0?<p className="flow-empty-connections">Este bloco ainda não possui conexões.</p>:null}
          {selectedNode?edges.filter(e=>e.from===selectedNode.id||e.to===selectedNode.id).map(e=><div key={e.id} className="flow-edge-row">
            <span>{e.from===selectedNode.id?"→ "+(byId[e.to]?.title||e.to):"← "+(byId[e.from]?.title||e.from)}</span>
            <input value={e.label||""} placeholder="Rótulo" onChange={ev=>setEdges(v=>v.map(x=>x.id===e.id?{...x,label:ev.target.value}:x))}/>
            <button onClick={async()=>{if(await confirmarExclusao("Excluir esta conexão do rascunho?"))setEdges(v=>v.filter(x=>x.id!==e.id));}} aria-label="Excluir conexão" data-ui-icon="true" data-ui-action="delete">×</button>
          </div>):null}
        </aside>
      </div>

      {simOpen?<div className="flow-sim-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSimOpen(false)}}>
        <section className="flow-sim-modal">
          <header className="flow-sim-head">
            <div>
              <span>SIMULADOR DO RASCUNHO</span>
              <h2>Teste do Fluxo da IA</h2>
              <p>Nenhuma mensagem real, etiqueta, orçamento ou pagamento será criado.</p>
            </div>
            <div>
              <button className="button-secondary" onClick={resetSimulator} data-ui-action="neutral">Reiniciar</button>
              <button className="flow-sim-close" onClick={()=>setSimOpen(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">×</button>
            </div>
          </header>

          <div className="flow-sim-body">
            <div className="flow-sim-chat">
              <div className="flow-sim-chat-head">
                <div className="flow-sim-avatar">FC</div>
                <div><strong>Fábrica dos Coletes</strong><span>Simulação · não envia WhatsApp</span></div>
              </div>

              <div className="flow-sim-messages">
                {simMessages.length===0?<div className="flow-sim-empty">Iniciando simulação...</div>:null}
                {simMessages.map(m=><div key={m.id} className={"flow-sim-msg "+m.role}>
                  <small>{m.role==="customer"?"Cliente":m.role==="ai"?"Tainá (I.A.)":"Sistema"}</small>
                  <div>{m.text}</div>
                </div>)}

                {simNode?.type==="customer"?<div className="flow-sim-waiting">
                  <strong>Agora escreva como o cliente.</strong>
                  {simNode.examples?.length?<div className="flow-sim-suggestions">
                    {simNode.examples.filter(Boolean).map((x,i)=><button key={i} onClick={()=>setSimInput(x)} data-ui-action="neutral">{x}</button>)}
                  </div>:null}
                </div>:null}

                {(simNode?.type==="ai"||simNode?.type==="condition"||simNode?.type==="catalog")&&simNode.choices?.length?<div className="flow-sim-choices">
                  {simNode.choices.map(choice=><button key={choice} onClick={()=>chooseSim(choice)} data-ui-action="neutral">{choice}</button>)}
                </div>:null}
              </div>

              <div className="flow-sim-compose">
                <input
                  value={simInput}
                  onChange={e=>setSimInput(e.target.value)}
                  onKeyDown={e=>{if(e.key==="Enter")sendSimCustomer()}}
                  placeholder={simNode?.type==="customer"||simNode?.type==="ai"?"Digite como o cliente responderia...":"Aguardando próxima etapa..."}
                  disabled={!(simNode?.type==="customer"||simNode?.type==="ai")}
                />
                <button onClick={sendSimCustomer} disabled={!(simNode?.type==="customer"||simNode?.type==="ai")||!simInput.trim()} data-ui-action="neutral">Enviar</button>
              </div>
            </div>

            <aside className="flow-sim-diagnostic">
              <h3>Leitura do fluxo</h3>
              <div className="flow-sim-kv"><span>Bloco atual</span><strong>{simNode?.title||"-"}</strong></div>
              <div className="flow-sim-kv"><span>Tipo</span><strong>{simNode?tipos.find(t=>t.type===simNode.type)?.label||simNode.type:"-"}</strong></div>
              <div className="flow-sim-kv"><span>ID</span><code>{simNode?.id||"-"}</code></div>
              <div className="flow-sim-kv"><span>Saídas</span><strong>{simNodeId?outgoing(simNodeId).length:0}</strong></div>

              <h3>Próximos caminhos</h3>
              <div className="flow-sim-paths">
                {simNodeId&&outgoing(simNodeId).length?outgoing(simNodeId).map(e=><div key={e.id}>
                  <b>{e.sourceHandle&&e.sourceHandle!=="__default"?e.sourceHandle:e.label||"Automático"}</b>
                  <span>→ {byId[e.to]?.title||e.to}</span>
                </div>):<p>Nenhuma saída conectada.</p>}
              </div>

              <h3>Histórico de blocos</h3>
              <div className="flow-sim-history">
                {simHistory.map((id,i)=><div key={i}><span>{i+1}</span><b>{byId[id]?.title||id}</b></div>)}
              </div>
            </aside>
          </div>
        </section>
      </div>:null}
      {modalFollowups?<div className="modal-backdrop" onMouseDown={()=>setModalFollowups(false)}>
        <div className="modal large" onMouseDown={e=>e.stopPropagation()} style={{width:"min(860px,94vw)"}}>
          <div className="modal-head">
            <div>
              <h2>Follow-ups do Fluxo da IA</h2>
              <p className="muted">Crie lembretes de retomada por contexto. Eles só serão enviados quando Chave Geral, Fluxo da IA e Follow-ups estiverem ativados.</p>
            </div>
            <button onClick={()=>setModalFollowups(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>
          <div style={{display:"grid",gap:10}}>
            {followups.map((f,i)=><div key={f.id} style={{border:"1px solid #e5e7eb",borderRadius:10,padding:10,display:"grid",gridTemplateColumns:"150px 100px 1fr auto",gap:8,alignItems:"start"}}>
              <select value={f.contexto} onChange={e=>setFollowups(v=>v.map((x,idx)=>idx===i?{...x,contexto:e.target.value as FollowupConfig["contexto"]}:x))}>
                <option value="ORCAMENTO">Orçamento</option>
                <option value="REPOSICAO">Reposição</option>
              </select>
              <label style={{display:"grid",gap:3,fontSize:11}}>Após (h)
                <input type="number" min={1} value={f.horas} onChange={e=>setFollowups(v=>v.map((x,idx)=>idx===i?{...x,horas:Number(e.target.value)}:x))}/>
              </label>
              <textarea rows={3} value={f.texto} placeholder="Mensagem do follow-up" onChange={e=>setFollowups(v=>v.map((x,idx)=>idx===i?{...x,texto:e.target.value}:x))}/>
              <div style={{display:"grid",gap:6}}>
                <label style={{fontSize:11}}><input type="checkbox" checked={f.ativo} onChange={e=>setFollowups(v=>v.map((x,idx)=>idx===i?{...x,ativo:e.target.checked}:x))}/> Ativo</label>
                <button className="button-secondary danger-link" type="button" onClick={async()=>{if(await confirmarExclusao("Excluir este follow-up do rascunho?"))setFollowups(v=>v.filter((_,idx)=>idx!==i));}} data-ui-action="delete">Excluir</button>
              </div>
            </div>)}
            {!followups.length?<div className="dashboard-empty">Nenhum follow-up configurado.</div>:null}
          </div>
          <div className="modal-footer" style={{display:"flex",justifyContent:"space-between",gap:8}}>
            <button className="button-secondary" type="button" onClick={novoFollowup} data-ui-action="add">+ Novo Follow-up</button>
            <div style={{display:"flex",gap:8}}>
              <button className="button-secondary" type="button" onClick={()=>setModalFollowups(false)} data-ui-action="neutral">Cancelar</button>
              <button className="primary" type="button" disabled={salvandoFollowups} onClick={salvarFollowups} data-ui-action="neutral">{salvandoFollowups?"Salvando...":"Salvar"}</button>
            </div>
          </div>
        </div>
      </div>:null}

    </main>
  </AppShell>
}



