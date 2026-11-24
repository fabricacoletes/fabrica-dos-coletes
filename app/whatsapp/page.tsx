"use client";
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";
import {dataPagamentoHoje} from "@/lib/payment-date";

import { ClipboardEvent as ReactClipboardEvent, CSSProperties, FormEvent, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import {etapaPorStatus,pedidoEmConcluidos} from "@/lib/order-stage-names";
import RetomarAtendimentoModal from "@/components/whatsapp/RetomarAtendimentoModal";
import AudioPlayer from "@/components/whatsapp/AudioPlayer";
import AppShell from "@/components/ui/AppShell";
import { formatPhone } from "@/lib/phone";
import { normalizarNomeCadastro } from "@/lib/commercial-name";

function nomeConversa(c:any){
  const nome=normalizarNomeCadastro(c?.cliente_nome||c?.nome)||formatPhone(c?.wa_id)||"Cliente";
  return nome;
}

function formatarDadoColetado(valor:any){
  if(valor==null)return "-";
  if(Array.isArray(valor)){
    if(!valor.length)return "-";
    return valor.map((item:any)=>{
      if(item&&typeof item==="object"){
        const quantidade=item.quantidade!=null?String(item.quantidade)+"x ":"";
        const descricao=item.descricao||item.produto||item.nome||item.item;
        if(descricao)return quantidade+String(descricao);
        return Object.entries(item).map(([k,v])=>k.replaceAll("_"," ")+": "+String(v)).join(" · ");
      }
      return String(item);
    }).join("\n");
  }
  if(typeof valor==="object"){
    return Object.entries(valor).map(([k,v])=>k.replaceAll("_"," ")+": "+String(v)).join(" · ");
  }
  return String(valor);
}



function ocultarAssinaturaVendedor(texto: unknown) {
  return String(texto || "").replace(/^\s*\*[^*\r\n]+\s+-\s+vendedor\*\s*/i, "");
}

function textoVisivelMensagem(texto: unknown, tipo?: string, saida = false) {
  const original = saida ? ocultarAssinaturaVendedor(texto) : String(texto || "");
  if (!["IMAGE", "VIDEO", "AUDIO", "DOCUMENT", "STICKER"].includes(String(tipo || "").toUpperCase())) return original;
  return original.split(/\[M[IÍ]DIA ANALISADA\]/i)[0].trim();
}

function renderizarTextoMensagem(texto:string){
  const partes=String(texto||"").split(/(https?:\/\/[^\s]+)/g);
  return partes.map((parte,i)=>{
    if(/^https?:\/\//i.test(parte)){
      return <a
        key={i}
        href={parte}
        target="_blank"
        rel="noopener noreferrer"
        className="wa-message-link"
      >{parte}</a>;
    }
    return <span key={i}>{parte}</span>;
  });
}

function AvatarWhatsapp({c,large=false,profileReady=false}:{c:any;large?:boolean;profileReady?:boolean}){
  const primeiroNome=String(c?.cliente_nome||c?.nome||"").trim().split(/\s+/)[0];
  const inicial=Array.from(primeiroNome||"").find(letra=>/\p{L}/u.test(letra))?.toLocaleUpperCase("pt-BR")||"C";
  const waId=String(c?.wa_id||c?.whatsapp||"").replace(/\D/g,"");
  const [tentativa,setTentativa]=useState(0);
  const [visivel,setVisivel]=useState(true);
  const [carregou,setCarregou]=useState(false);

  useEffect(()=>{
    setTentativa(0);
    setVisivel(true);
    setCarregou(false);
  },[waId]);

  // Quando o serviço termina de conectar/sincronizar, força uma nova tentativa.
  useEffect(()=>{
    if(!waId||carregou||!profileReady)return;
    setVisivel(false);
    const timer=window.setTimeout(()=>{
      setTentativa(v=>v+1);
      setVisivel(true);
    },1200);
    return ()=>window.clearTimeout(timer);
  },[profileReady,waId,carregou]);

  function falhou(){
    setCarregou(false);
    setVisivel(false);
    if(!waId)return;

    // O WhatsApp Web pode levar alguns minutos para sincronizar as fotos.
    // Não desistimos após um número fixo de tentativas: usamos backoff e
    // continuamos consultando até a foto ficar disponível.
    const espera=Math.min(60000,profileReady
      ?Math.max(6000,6000*Math.min(tentativa+1,5))
      :Math.max(15000,15000*Math.min(tentativa+1,4))
    );

    window.setTimeout(()=>{
      setTentativa(v=>v+1);
      setVisivel(true);
    },espera);
  }

  return <div className={"wa-avatar "+(large?"large":"")}>
    <span>{inicial}</span>
    {waId&&visivel?<img
      key={waId+"-"+tentativa}
      src={"/api/whatsapp/perfil/foto/"+encodeURIComponent(waId)+"?tentativa="+tentativa}
      alt=""
      style={{visibility:carregou?"visible":"hidden"}}
      onLoad={e=>{setCarregou(true);e.currentTarget.style.display="";window.dispatchEvent(new CustomEvent("fdc-profile-photo-available",{detail:{available:true}}));}}
      onError={falhou}
    />:null}
  </div>
}

const CATALOGO_CATEGORIAS=[
  ["INICIO","Informações"],
  ["CAMISA","Camisas"],
  ["COLETE","Coletes"],
  ["SHORT","Shorts"],
  ["ABADA","Abadás"],
  ["PERSONALIZADOS","Tamanhos"]
] as const;

function rotuloCategoriaCatalogo(valor:string){
  return CATALOGO_CATEGORIAS.find(([id])=>id===valor)?.[1]||valor;
}

function formatarMoedaInput(valor:string){
  const digitos=String(valor??"").replace(/\D/g,"");
  if(!digitos)return "";
  const centavos=Number(digitos)/100;
  return centavos.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

function moedaInputParaNumero(valor:string){
  const digitos=String(valor??"").replace(/\D/g,"");
  if(!digitos)return 0;
  return Number(digitos)/100;
}

export default function WhatsappPage(){
  const [larguraLista,setLarguraLista]=useState(340);
  const [detalhesTablet,setDetalhesTablet]=useState(false);
  const [conversaMobileAberta,setConversaMobileAberta]=useState(false);
  const [detalhesMinimizados,setDetalhesMinimizados]=useState(false);
  const redimensionandoLista=useRef<{inicioX:number;largura:number}|null>(null);
  useEffect(()=>{
    const salvo=Number(window.localStorage.getItem("fdc-whatsapp-list-width"));
    if(Number.isFinite(salvo)&&salvo>=240&&salvo<=620)setLarguraLista(salvo);
  },[]);
  function iniciarRedimensionamento(e:PointerEvent<HTMLDivElement>){
    if(e.button!==0)return;
    redimensionandoLista.current={inicioX:e.clientX,largura:larguraLista};
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function moverRedimensionamento(e:PointerEvent<HTMLDivElement>){
    const inicio=redimensionandoLista.current;
    if(!inicio)return;
    const limite=Math.max(240,Math.min(620,window.innerWidth-620));
    setLarguraLista(Math.max(240,Math.min(limite,inicio.largura+e.clientX-inicio.inicioX)));
  }
  function finalizarRedimensionamento(){redimensionandoLista.current=null;}
  useEffect(()=>{
    window.localStorage.setItem("fdc-whatsapp-list-width",String(larguraLista));
  },[larguraLista]);
  const [config,setConfig]=useState<any>(null);
  const [conversas,setConversas]=useState<any[]>([]);
  const [abaAtendimento,setAbaAtendimento]=useState<"ORCAMENTOS"|"ANDAMENTO"|"TODAS">("TODAS");
  const [movendoAba,setMovendoAba]=useState(false);
  const [avisoAba,setAvisoAba]=useState("");
  const revisaoLista=useRef(0);
  const pedidoLista=useRef(0);
  const [filtroResponsavel,setFiltroResponsavel]=useState("todos");
  useEffect(()=>{if(new URLSearchParams(window.location.search).get("wa"))setFiltroResponsavel("todos");},[]);
  const [vendedoresAtendimento,setVendedoresAtendimento]=useState<any[]>([]);
  const [usuarioAtendimento,setUsuarioAtendimento]=useState("");
  const [contagemAtendimento,setContagemAtendimento]=useState<any>({});
  const [destinoResponsavel,setDestinoResponsavel]=useState("");
  const [salvandoResponsavel,setSalvandoResponsavel]=useState(false);
  const [erroConversas,setErroConversas]=useState("");

  const paginasCarregadas=useRef(1);
  const [paginaConversas,definirPaginaConversas]=useState(1);
  function setPaginaConversas(pagina:number){
    paginasCarregadas.current=pagina;
    definirPaginaConversas(pagina);
  }
  const carregandoMaisRef=useRef(false);
  const [carregandoMaisConversas,setCarregandoMaisConversas]=useState(false);
  const [temMaisConversas,setTemMaisConversas]=useState(false);
  const [selecionada,setSelecionada]=useState<any>(null);
  const [linkInicialProcessado,setLinkInicialProcessado]=useState(false);
  const [conversaDoLink,setConversaDoLink]=useState<string|null>(null);
  const [mensagens,setMensagens]=useState<any[]>([]);
  const [retomadaAtendimento,setRetomadaAtendimento]=useState<{conversaId:string;mensagemId:string}|null>(null);
  const [retomandoAtendimento,setRetomandoAtendimento]=useState(false);
  const [erroRetomada,setErroRetomada]=useState("");
  const [avisoRetomada,setAvisoRetomada]=useState("");
  const enviosAguardandoStatus=useRef(new Map<string,string>());
  const conversaAtualRetomada=useRef<string|null>(null);
  useEffect(()=>{conversaAtualRetomada.current=selecionada?.id||null;setRetomadaAtendimento(null);setErroRetomada("");setAvisoRetomada("");},[selecionada?.id]);

  function abrirModalRetomada(conversaId:string,mensagemId:string){
    if(conversaAtualRetomada.current!==conversaId)return;
    setErroRetomada("");setAvisoRetomada("");setRetomadaAtendimento({conversaId,mensagemId});
  }
  async function conferirFalhaRetomada(conversaId:string,mensagemId:string,manual=false){
    try{
      const r=await fetch("/api/whatsapp/conversas/"+conversaId+"/retomar?mensagem_id="+encodeURIComponent(mensagemId),{cache:"no-store"});
      const d=await r.json();
      if(r.ok&&Number(d.codigo)===131047)abrirModalRetomada(conversaId,mensagemId);
      else if(manual)alert(d.erro||"Esta falha não está relacionada ao prazo de 24 horas.");
    }catch{if(manual)alert("Não foi possível consultar o motivo da falha. Tente novamente.");}
  }
  useEffect(()=>{
    for(const m of mensagens){
      const conversaId=enviosAguardandoStatus.current.get(m.id);
      if(!conversaId||conversaId!==selecionada?.id)continue;
      if(["ENTREGUE","LIDA"].includes(m.status))enviosAguardandoStatus.current.delete(m.id);
      if(m.status==="FALHA"){
        enviosAguardandoStatus.current.delete(m.id);
        if(Number(m.raw_json?.erro_envio?.codigo)===131047)abrirModalRetomada(conversaId,m.id);
        else void conferirFalhaRetomada(conversaId,m.id);
      }
    }
  },[mensagens,selecionada?.id]);
  async function retomarAtendimento(){
    if(!retomadaAtendimento||retomandoAtendimento)return;
    const alvo=retomadaAtendimento;
    setRetomandoAtendimento(true);setErroRetomada("");
    try{
      const r=await fetch("/api/whatsapp/conversas/"+alvo.conversaId+"/retomar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mensagem_id:alvo.mensagemId})});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(d.erro||"Não foi possível retomar o atendimento.");
      setAvisoRetomada("Mensagem de retomada solicitada. Aguarde a resposta do cliente para continuar a conversa.");
      await abrir(alvo.conversaId);
    }catch(e:any){setErroRetomada(e.message||"Não foi possível confirmar a retomada. Confira a conversa antes de tentar novamente.");}
    finally{setRetomandoAtendimento(false);}
  }
  const [temMensagensAnteriores,setTemMensagensAnteriores]=useState(false);
  const [carregandoAnteriores,setCarregandoAnteriores]=useState(false);
  const [busca,setBusca]=useState("");
  const [texto,setTexto]=useState("");
  const [respondendo,setRespondendo]=useState<any>(null);
  const [menuMensagem,setMenuMensagem]=useState<string|null>(null);
  const [historicoMensagem,setHistoricoMensagem]=useState<any>(null);
  const [preservacao,setPreservacao]=useState<any>(null);
  const [modalPreservacao,setModalPreservacao]=useState(false);
  const [verificandoPreservacao,setVerificandoPreservacao]=useState(false);
  const [resultadoPreservacao,setResultadoPreservacao]=useState<string|null>(null);
  async function verificarAnexos(){
    setVerificandoPreservacao(true);setResultadoPreservacao(null);
    try{
      const r=await fetch('/api/whatsapp/preservacao',{method:'POST'});
      if(!r.ok)throw Error('Falha na verificação.');
      const d=await r.json();
      if(!d.ok)throw Error('Falha na verificação.');
      setResultadoPreservacao(d.busy?'Já existe uma verificação em andamento. Tente atualizar em instantes.':
        d.saved||d.failed?`${d.saved} anexos com cópia conferida neste lote; ${d.failed} falhas com nova tentativa agendada.`:
        'Nenhum anexo disponível para tentativa neste momento. As falhas seguem a agenda de recuperação.');
      await carregarPreservacao();
    }catch{setResultadoPreservacao('Não foi possível concluir a verificação. Os anexos existentes foram preservados.');}
    finally{setVerificandoPreservacao(false);}
  }
  async function carregarPreservacao(){
    const r=await fetch('/api/whatsapp/preservacao',{cache:'no-store'});
    if(r.ok)setPreservacao(await r.json());
  }
  useEffect(()=>{void carregarPreservacao();const timer=setInterval(()=>{void carregarPreservacao();},300000);return()=>clearInterval(timer);},[]);
  async function abrirHistoricoMensagem(id:string){
    setMenuMensagem(null);setHistoricoMensagem({loading:true});
    try{const r=await fetch('/api/whatsapp/mensagens/'+id,{cache:'no-store'});const d=await r.json();
      setHistoricoMensagem(r.ok?d:{erro:d.erro||'Não foi possível consultar o histórico.'});
    }catch{setHistoricoMensagem({erro:'Não foi possível consultar o histórico.'});}
  }

  useEffect(()=>{
    setMenuMensagem(null);
  },[selecionada?.id]);
  useEffect(()=>{
    if(!menuMensagem)return;
    function fecharFora(e:globalThis.PointerEvent){
      if(!(e.target instanceof Element)||!e.target.closest(".wa-message-menu"))setMenuMensagem(null);
    }
    function fecharTeclado(e:KeyboardEvent){
      if(e.key==="Escape"){
        const toggle=document.querySelector<HTMLButtonElement>('.wa-message-menu-toggle[aria-expanded="true"]');
        setMenuMensagem(null);
        toggle?.focus();
      }
    }
    document.addEventListener("pointerdown",fecharFora);
    document.addEventListener("keydown",fecharTeclado);
    return ()=>{
      document.removeEventListener("pointerdown",fecharFora);
      document.removeEventListener("keydown",fecharTeclado);
    };
  },[menuMensagem]);
  const [enviando,setEnviando]=useState(false);
  const [anexando,setAnexando]=useState(false);
  const envioArquivoRef=useRef(false);
  const [imagemColada,setImagemColada]=useState<{arquivo:File;conversaId:string}|null>(null);
  const [previewImagemColada,setPreviewImagemColada]=useState("");
  const [erroImagemColada,setErroImagemColada]=useState("");
  useEffect(()=>{
    if(imagemColada&&imagemColada.conversaId!==selecionada?.id)setTexto("");
    setImagemColada(null);setErroImagemColada("");
  },[selecionada?.id]);
  useEffect(()=>{
    if(!imagemColada){setPreviewImagemColada("");return;}
    const url=URL.createObjectURL(imagemColada.arquivo);
    setPreviewImagemColada(url);
    return ()=>URL.revokeObjectURL(url);
  },[imagemColada]);
  function colarImagemChat(e:ReactClipboardEvent<HTMLFormElement>){
    const item=Array.from(e.clipboardData.items).find(item=>item.kind==="file"&&item.type.startsWith("image/"));
    if(!item)return; // Preserve the browser's normal text paste.
    e.preventDefault();
    if(!selecionada||enviando||anexando||envioArquivoRef.current||gravando)return;
    if(respondendo){setErroImagemColada("Cancele a resposta selecionada antes de colar a imagem.");return;}
    const arquivo=item.getAsFile();
    if(!arquivo)return;
    if(!["image/png","image/jpeg","image/webp"].includes(arquivo.type)){
      setErroImagemColada("Cole uma imagem PNG, JPG ou WebP.");return;
    }
    if(!arquivo.size||arquivo.size>5*1024*1024){
      setErroImagemColada("A imagem deve ter até 5 MB.");return;
    }
    const ext=arquivo.type==="image/jpeg"?"jpg":arquivo.type==="image/webp"?"webp":"png";
    const nome=arquivo.name||"imagem-colada-"+Date.now()+"."+ext;
    setImagemColada({arquivo:new File([arquivo],nome,{type:arquivo.type}),conversaId:selecionada.id});
    setErroImagemColada("");
    e.currentTarget.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  }

  const [gravando,setGravando]=useState(false);
  const arquivoChatRef=useRef<HTMLInputElement|null>(null);
  const gravadorRef=useRef<MediaRecorder|null>(null);
  const capturaRef=useRef<MediaStream|null>(null);
  const sessaoGravacaoRef=useRef(0);
  const iniciandoGravacaoRef=useRef(false);
  useEffect(()=>{
    cancelarGravacao();
    return cancelarGravacao;
  },[selecionada?.id]);
  const [diagnostico,setDiagnostico]=useState<any>(null);
  const [testando,setTestando]=useState(false);
  const [alterandoAutomacao,setAlterandoAutomacao]=useState(false);
  const [alterandoIaDinamica,setAlterandoIaDinamica]=useState(false);
  const [etiquetas,setEtiquetas]=useState<any[]>([]);
  const [filtroEtiqueta,setFiltroEtiqueta]=useState("");
  const [somenteNaoLidas,setSomenteNaoLidas]=useState(false);
  const [comandos,setComandos]=useState<any[]>([]);
  const [modalComandos,setModalComandos]=useState(false);
  const [modalAutomacao,setModalAutomacao]=useState(false);
  const [estadoIaColetiva,setEstadoIaColetiva]=useState<{total:number;ligadas:number;todasLigadas:boolean}|null>(null);
  const [salvandoIaColetiva,setSalvandoIaColetiva]=useState(false);
  const [salvandoAutomacao,setSalvandoAutomacao]=useState(false);
  const [modalEtiquetas,setModalEtiquetas]=useState(false);
  const [novaEtiqueta,setNovaEtiqueta]=useState({nome:"",cor:"#2563EB"});
  const [editandoEtiqueta,setEditandoEtiqueta]=useState<any>(null);
  const [salvandoEtiqueta,setSalvandoEtiqueta]=useState(false);
  const [modalFotos,setModalFotos]=useState(false);
  const [perfilStatus,setPerfilStatus]=useState<any>(null);
  const [fotoExibida,setFotoExibida]=useState(false);
  const [qrNonce,setQrNonce]=useState(0);
  const [gerandoQr,setGerandoQr]=useState(false);
  const [editandoComando,setEditandoComando]=useState<any>(null);
  const [confirmarEnvioComando,setConfirmarEnvioComando]=useState(false);
  const [enviandoComando,setEnviandoComando]=useState(false);
  const [formComando,setFormComando]=useState<any>({comando:"/",nome:"",gatilhos:"",texto:"",automatico:false,ativo:true,arquivo:null});
  const [editandoMensagem,setEditandoMensagem]=useState<any>(null);
  const [excluindoMensagem,setExcluindoMensagem]=useState<any>(null);
  const [excluindoConversa,setExcluindoConversa]=useState<any>(null);
  const [preparandoExclusao,setPreparandoExclusao]=useState(false);
  const [excluindoConversaAgora,setExcluindoConversaAgora]=useState(false);
  const [erroExclusaoConversa,setErroExclusaoConversa]=useState("");

  const [salvandoMensagem,setSalvandoMensagem]=useState(false);
  const [visualizandoMidia,setVisualizandoMidia]=useState<any>(null);
  const [pagamentoMensagem,setPagamentoMensagem]=useState<any>(null);
  const [recebimentoConferido,setRecebimentoConferido]=useState(false);
  const [pagamentoForm,setPagamentoForm]=useState({valor:"",forma:"PIX",parcelas:"1",data_pagamento:dataPagamentoHoje(),reposicao:false});
  const [salvandoPagamento,setSalvandoPagamento]=useState(false);
  const [modalEvento,setModalEvento]=useState(false);
  const [salvandoEvento,setSalvandoEvento]=useState(false);
  const [eventoForm,setEventoForm]=useState<any>({tipo:"CONTATO",titulo:"",data_inicio:"",descricao:""});
  const mensagensRef=useRef<HTMLDivElement|null>(null);
  const ultimaConversaScrollRef=useRef<string|null>(null);
  const ultimaQtdMensagensRef=useRef(0);
  const [modalCatalogo,setModalCatalogo]=useState(false);
  const [catalogoMidias,setCatalogoMidias]=useState<any[]>([]);
  const [catalogoFiltro,setCatalogoFiltro]=useState("INICIO");
  const [catalogoSalvando,setCatalogoSalvando]=useState(false);
  const [catalogoEnviando,setCatalogoEnviando]=useState<string|null>(null);
  const [catalogoEditando,setCatalogoEditando]=useState<any>(null);
  const [catalogoTituloEdit,setCatalogoTituloEdit]=useState("");
  const [catalogoLegendaEdit,setCatalogoLegendaEdit]=useState("");
  const [catalogoPreview,setCatalogoPreview]=useState<any>(null);
  const [catalogoForm,setCatalogoForm]=useState<any>({categoria:"INICIO",titulo:"",legenda:"",ordem:"0",arquivo:null});

  async function carregarCatalogo(){
    const r=await fetch("/api/whatsapp/catalogo",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível carregar o catálogo.");return}
    setCatalogoMidias(d.midias??[]);
  }

  async function abrirCatalogo(){
    setModalCatalogo(true);
    await carregarCatalogo();
  }

  async function adicionarMidiaCatalogo(e:FormEvent){
    e.preventDefault();
    if(!catalogoForm.arquivo)return;
    setCatalogoSalvando(true);
    const fd=new FormData();
    fd.set("arquivo",catalogoForm.arquivo);
    fd.set("categoria",catalogoForm.categoria);
    fd.set("titulo",catalogoForm.titulo||"");
    fd.set("legenda",catalogoForm.legenda);
    fd.set("ordem",catalogoForm.ordem);
    const r=await fetch("/api/whatsapp/catalogo",{method:"POST",body:fd});
    const d=await r.json().catch(()=>({}));
    setCatalogoSalvando(false);
    if(!r.ok){alert(d.erro??"Não foi possível adicionar a mídia.");return}
    setCatalogoForm({categoria:catalogoForm.categoria,titulo:"",legenda:"",ordem:"0",arquivo:null});
    await carregarCatalogo();
  }

  async function atualizarMidiaCatalogo(midia:any,patch:any){
    const r=await fetch("/api/whatsapp/catalogo",{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...midia,...patch})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível atualizar a mídia.");return}
    await carregarCatalogo();
  }

  function abrirEdicaoCatalogo(midia:any){
    setCatalogoEditando(midia);
    setCatalogoTituloEdit(String(midia.titulo??""));
    setCatalogoLegendaEdit(String(midia.legenda??""));
  }

  async function salvarLegendaCatalogo(e:FormEvent){
    e.preventDefault();
    if(!catalogoEditando)return;
    setCatalogoSalvando(true);
    const r=await fetch("/api/whatsapp/catalogo",{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...catalogoEditando,titulo:catalogoTituloEdit,legenda:catalogoLegendaEdit})
    });
    const d=await r.json().catch(()=>({}));
    setCatalogoSalvando(false);
    if(!r.ok){alert(d.erro??"Não foi possível salvar a legenda.");return}
    setCatalogoEditando(null);
    await carregarCatalogo();
  }

  async function enviarMidiaCatalogoChat(midia:any){
    if(!selecionada?.id){alert("Selecione uma conversa antes de enviar.");return}
    setCatalogoEnviando(String(midia.id));
    const r=await fetch("/api/whatsapp/catalogo/enviar",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({threadId:selecionada.id,midiaId:midia.id})
    });
    const d=await r.json().catch(()=>({}));
    setCatalogoEnviando(null);
    if(!r.ok){alert(d.erro??"Não foi possível enviar a mídia.");return}
    await abrir(selecionada.id);
  }

  async function enviarCategoriaCatalogoChat(){
    if(!selecionada?.id){alert("Selecione uma conversa antes de enviar.");return}
    if(!catalogoFiltro){alert("Selecione uma categoria para enviar.");return}
    setCatalogoEnviando("categoria:"+catalogoFiltro);
    const r=await fetch("/api/whatsapp/catalogo/enviar",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({threadId:selecionada.id,categoria:catalogoFiltro})
    });
    const d=await r.json().catch(()=>({}));
    setCatalogoEnviando(null);
    if(!r.ok){alert(d.erro??"Não foi possível enviar a categoria.");return}
    await abrir(selecionada.id);
  }



  async function excluirMidiaCatalogo(midia:any){
    if(!await confirmarExclusao('Excluir "'+midia.nome_arquivo+'" do catálogo?'))return;
    const r=await fetch("/api/whatsapp/catalogo",{
      method:"DELETE",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id:midia.id})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível excluir a mídia.");return}
    await carregarCatalogo();
  }

  async function carregarComandos(){
    const r=await fetch("/api/whatsapp/respostas",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    setComandos(d.respostas??[]);
  }

  function novoComando(){
    setEditandoComando(null);
    setFormComando({comando:"/",nome:"",gatilhos:"",texto:"",automatico:false,ativo:true,arquivo:null});
  }

  function editarComando(c:any){
    setEditandoComando(c);
    setFormComando({
      comando:c.comando??"/",
      nome:c.nome??"",
      gatilhos:(c.gatilhos??[]).join("\n"),
      texto:c.texto??"",
      automatico:c.automatico!==false,
      ativo:c.ativo!==false,
      arquivo:null,
      arquivo_nome:c.arquivo_nome??null,
      arquivo_tipo:c.arquivo_tipo??null
    });
  }

  function abrirConfirmacaoEnvioComando(){
    if(!selecionada?.id||!editandoComando?.id)return;
    setConfirmarEnvioComando(true);
  }

  async function confirmarEnvioComandoAtual(){
    if(!selecionada?.id||!editandoComando?.id||!formComando.comando)return;
    setEnviandoComando(true);
    const r=await fetch("/api/whatsapp/conversas/"+selecionada.id+"/mensagens",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({texto:String(formComando.comando).trim()})
    });
    const d=await r.json().catch(()=>({}));
    setEnviandoComando(false);
    if(!r.ok){
      if(Number(d.codigo)===131047&&d.mensagem_id){setConfirmarEnvioComando(false);abrirModalRetomada(selecionada.id,d.mensagem_id);return;}
      alert(d.erro??"Não foi possível enviar o comando.");
      return;
    }
    if(d.mensagem?.id)enviosAguardandoStatus.current.set(d.mensagem.id,selecionada.id);
    setConfirmarEnvioComando(false);
    await abrir(selecionada.id);
  }

  async function salvarComando(e:FormEvent){
    e.preventDefault();
    const temAnexo=Boolean(formComando.arquivo||formComando.arquivo_nome);
    if(!String(formComando.texto||"").trim()&&!temAnexo){
      alert("Informe um texto ou adicione uma imagem/documento ao comando.");
      return;
    }
    const payload={
      ...formComando,
      arquivo:undefined,
      gatilhos:String(formComando.gatilhos??"").split(/\n|,/).map((x:string)=>x.trim()).filter(Boolean)
    };
    const url=editandoComando?"/api/whatsapp/respostas/"+editandoComando.id:"/api/whatsapp/respostas";
    const r=await fetch(url,{method:editandoComando?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível salvar o comando.");return}

    const respostaId=editandoComando?.id||d?.resposta?.id;
    if(formComando.arquivo&&respostaId){
      const fd=new FormData();
      fd.set("arquivo",formComando.arquivo);
      const ar=await fetch("/api/whatsapp/respostas/"+respostaId+"/arquivo",{method:"POST",body:fd});
      const ad=await ar.json().catch(()=>({}));
      if(!ar.ok){
        alert("Comando salvo, mas não foi possível salvar o anexo: "+(ad.erro??"Falha ao salvar o arquivo no servidor."));
        await carregarComandos();
        return;
      }
    }

    await carregarComandos();
    novoComando();
  }

  async function removerAnexoComando(){
    if(!editandoComando?.id)return;
    if(!await confirmarExclusao("Remover o anexo deste comando?"))return;
    const r=await fetch("/api/whatsapp/respostas/"+editandoComando.id+"/arquivo",{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível remover o anexo.");return}
    await carregarComandos();
    setFormComando((v:any)=>({...v,arquivo:null,arquivo_nome:null,arquivo_tipo:null}));
    setEditandoComando((v:any)=>v?{...v,arquivo_nome:null,arquivo_tipo:null}:v);
  }

  async function excluirComando(){
    if(!editandoComando)return;
    const nome=editandoComando.comando||editandoComando.nome||"este comando";
    if(!await confirmarExclusao('Excluir definitivamente o comando "'+nome+'"?'))return;

    const r=await fetch("/api/whatsapp/respostas/"+editandoComando.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível excluir o comando.");return}

    await carregarComandos();
    novoComando();
  }


  function urlConversas(pagina=1,atualizarTodas=false){
    const q=new URLSearchParams({pagina:String(pagina),responsavel:filtroResponsavel,aba:abaAtendimento});
    if(atualizarTodas&&paginasCarregadas.current>1)q.set("paginas",String(paginasCarregadas.current));
    if(busca.trim())q.set("busca",busca.trim());
    if(filtroEtiqueta)q.set("etiqueta",filtroEtiqueta);
    if(somenteNaoLidas)q.set("naoLidas","1");
    return "/api/whatsapp/conversas?"+q.toString();
  }
  async function carregarConversas(){
    if(carregandoMaisRef.current)return;
    const pedido=++pedidoLista.current;
    const revisao=revisaoLista.current;
    const paginas=paginasCarregadas.current;
    const r=await fetch(urlConversas(1,true),{cache:"no-store"});
    const d=await r.json();
    if(revisao!==revisaoLista.current||pedido!==pedidoLista.current||paginas!==paginasCarregadas.current)return;
    if(!r.ok){setErroConversas(d.erro||"Não foi possível carregar os atendimentos.");return;}
    setErroConversas("");
    setUsuarioAtendimento(d.usuario_id||"");
    setVendedoresAtendimento(d.vendedores||[]);
    setContagemAtendimento(d.contagem||{});
    setConversas(d.conversas??[]);
    setTemMaisConversas(Boolean(d.temMais));
  }
  async function carregarMaisConversas(){
    if(carregandoMaisRef.current||!temMaisConversas)return;
    carregandoMaisRef.current=true;
    setCarregandoMaisConversas(true);
    const revisao=revisaoLista.current;
    const pedido=++pedidoLista.current;
    const proxima=paginasCarregadas.current+1;
    try{
      // Refresh the complete window so new messages cannot shift page boundaries
      // into duplicates or missing conversations while the list is growing.
      const url=new URL(urlConversas(),window.location.origin);
      url.searchParams.set("paginas",String(proxima));
      const r=await fetch(url.pathname+url.search,{cache:"no-store",signal:AbortSignal.timeout(10000)});
      const d=await r.json();
      if(revisao!==revisaoLista.current||pedido!==pedidoLista.current)return;
      if(!r.ok){setErroConversas(d.erro||"Não foi possível carregar mais atendimentos.");return;}
      setErroConversas("");
      setUsuarioAtendimento(d.usuario_id||"");
      setVendedoresAtendimento(d.vendedores||[]);
      setContagemAtendimento(d.contagem||{});
      setPaginaConversas(proxima);
      setConversas(d.conversas??[]);
      setTemMaisConversas(Boolean(d.temMais));
    }catch{setErroConversas("Não foi possível carregar mais atendimentos. Tente novamente.");}
    finally{carregandoMaisRef.current=false;setCarregandoMaisConversas(false);}
  }

  async function registrarTextoConferido(mensagemId:string){
    const texto=window.prompt("Cole o texto original que você conferiu nesta mesma conversa do WhatsApp Web. Ele será identificado como registro manual.");
    if(!texto?.trim())return;
    const r=await fetch("/api/whatsapp/mensagens/"+mensagemId+"/recuperar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fonte:"CONFERENCIA_MANUAL_WHATSAPP_WEB",texto})});
    const d=await r.json().catch(()=>({}));if(!r.ok){alert(d.erro||"Não foi possível registrar o texto.");return;}
    if(selecionada?.id)await abrir(selecionada.id);
  }

  async function recuperarMensagem(mensagemId:string){
    const r=await fetch("/api/whatsapp/mensagens/"+mensagemId+"/recuperar",{method:"POST"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro||"Não foi possível recuperar o conteúdo.");return;}
    if(selecionada?.id)await abrir(selecionada.id);
  }

  async function abrir(id:string){
    if(id!==selecionada?.id){setRespondendo(null);setModalPedidos(false);setErroPedido("");}
    const revisao=revisaoLista.current;
    const r=await fetch("/api/whatsapp/conversas/"+id+"?markRead="+(document.visibilityState==="visible"?"1":"0"),{cache:"no-store"});
    const d=await r.json();
    if(!r.ok||revisao!==revisaoLista.current)return;
    setSelecionada(d.conversa);
    setMensagens(d.mensagens??[]);
    setTemMensagensAnteriores((d.mensagens??[]).length>=500);
    await carregarConversas();
  }

  async function prepararExclusaoConversa(){
    if(!selecionada?.id||preparandoExclusao)return;
    const alvo={...selecionada};
    setPreparandoExclusao(true);setErroExclusaoConversa("");
    try{
      const r=await fetch("/api/whatsapp/conversas/"+alvo.id+"/excluir",{cache:"no-store"});
      const d=await r.json();
      if(!r.ok)throw Error(d.erro||"Não foi possível conferir a conversa no WhatsApp.");
      setExcluindoConversa({...alvo,...d});
    }catch(e:any){alert(e.message||"Não foi possível preparar a exclusão.");}
    finally{setPreparandoExclusao(false);}
  }
  async function confirmarExclusaoConversa(){
    if(!excluindoConversa||excluindoConversaAgora)return;
    const alvo=excluindoConversa;
    setExcluindoConversaAgora(true);setErroExclusaoConversa("");
    try{
      const r=await fetch("/api/whatsapp/conversas/"+alvo.id+"/excluir",{
        method:"DELETE",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({confirmar:true,confirmation:alvo.confirmation,ultima_mensagem_id:alvo.ultima_mensagem_id})
      });
      const d=await r.json();
      if(!r.ok)throw Error(d.erro||"Não foi possível excluir a conversa.");
      revisaoLista.current++;
      setSelecionada(null);setMensagens([]);setTexto("");setRespondendo(null);
      setExcluindoConversa(null);setConversaMobileAberta(false);
      await carregarConversas();
    }catch(e:any){setErroExclusaoConversa(e.message||"Não foi possível excluir a conversa.");}
    finally{setExcluindoConversaAgora(false);}
  }

  async function carregarMensagensAnteriores(){
    if(!selecionada?.id||carregandoAnteriores||!mensagens.length)return;
    const primeira=mensagens[0];
    const cursor=new Date(primeira.criado_em).toISOString()+"|"+primeira.id;
    setCarregandoAnteriores(true);
    try{
      const el=mensagensRef.current;
      const altura=el?.scrollHeight||0;
      const r=await fetch("/api/whatsapp/conversas/"+selecionada.id+"/historico?antes="+encodeURIComponent(cursor),{cache:"no-store"});
      if(!r.ok)return;
      const d=await r.json();
      setMensagens(atuais=>[...(d.mensagens||[]).filter((m:any)=>!atuais.some((a:any)=>a.id===m.id)),...atuais]);
      setTemMensagensAnteriores(Boolean(d.temMais));
      requestAnimationFrame(()=>{const atual=mensagensRef.current;if(atual)atual.scrollTop=atual.scrollHeight-altura;});
    }finally{setCarregandoAnteriores(false);}
  }

  useEffect(()=>{
    if(linkInicialProcessado)return;
    let ativo=true;
    async function localizarConversaDoLink(){
      const alvo=String(new URLSearchParams(window.location.search).get("wa")||"").replace(/\D/g,"");
      if(!alvo){setLinkInicialProcessado(true);return;}
      try{
        // Links de Vendas/Clientes devem localizar a conversa em qualquer aba.
        const q=new URLSearchParams({responsavel:"todos",aba:"TODAS",busca:alvo});
        const r=await fetch("/api/whatsapp/conversas?"+q,{cache:"no-store"});
        const d=await r.json();
        if(!ativo||!r.ok)return;
        const local=alvo.startsWith("55")?alvo.slice(2):alvo;
        const encontrada=(d.conversas||[]).find((c:any)=>{
          const numero=String(c.wa_id||"").replace(/\D/g,"");
          return numero===alvo||(numero.startsWith("55")?numero.slice(2):numero)===local;
        });
        setLinkInicialProcessado(true);
        if(encontrada){
          revisaoLista.current++;
          setAbaAtendimento(encontrada.aba_atendimento==="ANDAMENTO"?"ANDAMENTO":"ORCAMENTOS");
          setConversas([]);setPaginaConversas(1);
          setConversaDoLink(encontrada.id);
          window.history.replaceState({},"","/whatsapp");
        }
      }catch{if(ativo)setLinkInicialProcessado(true);}
    }
    localizarConversaDoLink();
    return ()=>{ativo=false;};
  },[linkInicialProcessado]);

  useEffect(()=>{
    if(!conversaDoLink)return;
    setConversaDoLink(null);setConversaMobileAberta(true);
    abrir(conversaDoLink);
  },[conversaDoLink,abaAtendimento]);

  // Inbox polling must never wait for settings, commands or read receipts.
  useEffect(()=>{
    let ativo=true,atualizando=false;
    async function atualizar(){
      if(atualizando||carregandoMaisRef.current)return;
      atualizando=true;
      const revisao=revisaoLista.current,pedido=++pedidoLista.current;
      try{
        const r=await fetch(urlConversas(1,true),{cache:"no-store",signal:AbortSignal.timeout(10000)});
        const conv=await r.json();
        if(!ativo||revisao!==revisaoLista.current||pedido!==pedidoLista.current)return;
        if(!r.ok){setErroConversas(conv.erro||"Não foi possível atualizar os atendimentos.");return;}
        setUsuarioAtendimento(conv.usuario_id||"");
        setVendedoresAtendimento(conv.vendedores||[]);
        setContagemAtendimento(conv.contagem||{});
        setErroConversas("");
        setConversas(conv.conversas??[]);
        setTemMaisConversas(Boolean(conv.temMais));
      }catch{/* Preserve the last confirmed list on transient failures. */}
      finally{atualizando=false;}
    }
    const aoVoltar=()=>{if(document.visibilityState==="visible")void atualizar();};
    void atualizar();
    const timer=setInterval(atualizar,3000);
    window.addEventListener("focus",aoVoltar);
    document.addEventListener("visibilitychange",aoVoltar);
    return ()=>{ativo=false;clearInterval(timer);window.removeEventListener("focus",aoVoltar);document.removeEventListener("visibilitychange",aoVoltar);};
  },[busca,filtroEtiqueta,somenteNaoLidas,filtroResponsavel,paginaConversas,abaAtendimento]);

  useEffect(()=>{
    let ativo=true,atualizando=false;
    async function atualizar(){
      if(atualizando)return;
      atualizando=true;
      try{
        await Promise.allSettled([
          ["/api/whatsapp/configuracao",setConfig,""],
          ["/api/whatsapp/etiquetas",setEtiquetas,"etiquetas"],
          ["/api/whatsapp/respostas",setComandos,"respostas"]
        ].map(async([url,setter,key])=>{
          const r=await fetch(url as string,{cache:"no-store",signal:AbortSignal.timeout(10000)});
          if(!r.ok)return;
          const d=await r.json();
          if(ativo)(setter as (v:any)=>void)(key?d[key as string]??[]:d);
        }));
      }finally{atualizando=false;}
    }
    void atualizar();const timer=setInterval(atualizar,15000);
    return ()=>{ativo=false;clearInterval(timer);};
  },[]);

  useEffect(()=>{
    if(!selecionada?.id)return;
    let ativo=true,atualizando=false;
    const id=selecionada.id;
    async function atualizar(){
      if(atualizando)return;
      atualizando=true;
      try{
        const revisao=revisaoLista.current;
        const painel=mensagensRef.current;
        const visivel=document.visibilityState==="visible"&&painel&&painel.scrollHeight-painel.scrollTop-painel.clientHeight<100;
        const r=await fetch("/api/whatsapp/conversas/"+id+"?markRead="+(visivel?"1":"0"),{cache:"no-store",signal:AbortSignal.timeout(10000)});
        const d=await r.json();
        if(!ativo||revisao!==revisaoLista.current)return;
        if(r.status===404){setSelecionada(null);setMensagens([]);setRespondendo(null);setConversaMobileAberta(false);return;}
        if(!r.ok||!d.conversa)return;
        setSelecionada(d.conversa);
        setMensagens(atuais=>[...atuais.filter((m:any)=>!(d.mensagens??[]).some((r:any)=>r.id===m.id)),...(d.mensagens??[])]);
      }catch{/* A receipt failure must not stop inbox synchronization. */}
      finally{atualizando=false;}
    }
    void atualizar();const timer=setInterval(atualizar,3000);
    return ()=>{ativo=false;clearInterval(timer);};
  },[selecionada?.id]);

  useEffect(()=>{
    const el=mensagensRef.current;
    if(!el||!selecionada?.id)return;

    const mudouConversa=ultimaConversaScrollRef.current!==selecionada.id;
    const qtdAnterior=ultimaQtdMensagensRef.current;
    const recebeuNovas=mensagens.length>qtdAnterior;
    const distanciaDoFim=el.scrollHeight-el.scrollTop-el.clientHeight;
    const estavaPertoDoFim=distanciaDoFim<180;

    if(mudouConversa){
      requestAnimationFrame(()=>{
        const atual=mensagensRef.current;
        if(atual)atual.scrollTop=atual.scrollHeight;
      });
      ultimaConversaScrollRef.current=selecionada.id;
    }else if(recebeuNovas&&estavaPertoDoFim){
      requestAnimationFrame(()=>{
        const atual=mensagensRef.current;
        if(atual)atual.scrollTop=atual.scrollHeight;
      });
    }

    ultimaQtdMensagensRef.current=mensagens.length;
  },[selecionada?.id,mensagens.length]);

  useEffect(()=>{
    let ativo=true;
    async function atualizarPerfil(){
      const r=await fetch("/api/whatsapp/perfil/status",{cache:"no-store"});
      const d=await r.json().catch(()=>({ok:false,state:"INDISPONIVEL"}));
      if(ativo){
        setPerfilStatus(d);
        if(!d?.ready && !d?.hasQr && d?.state && d.state!=="INATIVO")setQrNonce(Date.now());
      }
    }
    atualizarPerfil();
    const timer=setInterval(atualizarPerfil,5000);
    return ()=>{ativo=false;clearInterval(timer)};
  },[]);

  const filtradas=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    return conversas.filter(c=>{
      if(abaAtendimento!=="TODAS"&&(c.aba_atendimento||"ORCAMENTOS")!==abaAtendimento)return false;
      if(filtroResponsavel==="meus"&&c.responsavel_id!==usuarioAtendimento)return false;
      if(filtroResponsavel==="sem"&&c.responsavel_id)return false;
      if(!["meus","sem","todos"].includes(filtroResponsavel)&&c.responsavel_id!==filtroResponsavel)return false;
      if(somenteNaoLidas && Number(c.nao_lidas||0)<=0)return false;
      if(filtroEtiqueta && !(c.etiquetas??[]).some((e:any)=>e.id===filtroEtiqueta))return false;
      if(!q)return true;
      return [
        c.nome,c.cliente_nome,c.wa_id,c.equipe_empresa,c.processo_numero,c.ultima_mensagem,
        ...(c.pedidos_busca??[]).flatMap((p:any)=>["#"+p.numero,p.equipe_empresa]),
        ...(c.etiquetas??[]).map((e:any)=>e.nome)
      ].filter(Boolean).some(x=>String(x).toLowerCase().includes(q));
    });
  },[busca,conversas,somenteNaoLidas,filtroEtiqueta,filtroResponsavel,usuarioAtendimento,abaAtendimento]);

  async function marcarComoNaoLida(){
    if(!selecionada?.id)return;
    const r=await fetch("/api/whatsapp/conversas/"+selecionada.id,{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({marcar_nao_lida:true})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível marcar a conversa como não lida.");return}
    setSelecionada((atual:any)=>atual?{...atual,nao_lidas:Math.max(1,Number(atual.nao_lidas||0))}:atual);
    setConversas(lista=>lista.map((c:any)=>c.id===selecionada.id?{...c,nao_lidas:Math.max(1,Number(c.nao_lidas||0))}:c));
  }

  async function enviar(e:FormEvent){
    e.preventDefault();
    if(!selecionada||enviando||anexando||envioArquivoRef.current||gravando)return;
    const imagem=imagemColada?.conversaId===selecionada.id?imagemColada:null;
    if(imagem){
      const conversaId=selecionada.id;
      const enviada=await enviarArquivoChat(imagem.arquivo,texto.trim());
      if(enviada){
        setImagemColada(atual=>atual===imagem?null:atual);
        if(conversaAtualRetomada.current===conversaId)setTexto("");
      }
      return;
    }
    if(!texto.trim())return;
    const conversaId=selecionada.id;
    setEnviando(true);
    try{
    const r=await fetch("/api/whatsapp/conversas/"+conversaId+"/mensagens",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({texto:texto.trim(),reply_to:respondendo?.id||null})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      if(Number(d.codigo)===131047&&d.mensagem_id)abrirModalRetomada(conversaId,d.mensagem_id);
      else alert(d.erro??"Não foi possível enviar.");
      return;
    }
    if(d.mensagem?.id)enviosAguardandoStatus.current.set(d.mensagem.id,conversaId);
    setTexto("");setRespondendo(null);await abrir(conversaId);
    }catch{alert("Não foi possível confirmar o envio. Confira a conversa antes de tentar novamente.");}
    finally{setEnviando(false);}
  }

  async function enviarArquivoChat(arquivo:File,legenda=""):Promise<boolean>{
    if(!selecionada||anexando||envioArquivoRef.current)return false;
    if(respondendo){alert("Envie a resposta como texto ou cancele a seleção antes de anexar.");return false;}
    const conversaId=selecionada.id;
    envioArquivoRef.current=true;setAnexando(true);
    try{
      const fd=new FormData();fd.append("arquivo",arquivo);
      if(legenda)fd.append("legenda",legenda);
      const r=await fetch("/api/whatsapp/conversas/"+conversaId+"/anexos",{method:"POST",body:fd});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(d.erro||"Não foi possível enviar o arquivo.");
      // A confirmed send must not be retried because refreshing the screen failed.
      if(conversaAtualRetomada.current===conversaId)await abrir(conversaId).catch(()=>{});
      else await carregarConversas().catch(()=>{});
      return true;
    }catch(e:any){alert(e?.message||"Falha ao enviar anexo.");return false;}
    finally{envioArquivoRef.current=false;setAnexando(false);if(arquivoChatRef.current)arquivoChatRef.current.value="";}
  }
  function cancelarGravacao(){
    sessaoGravacaoRef.current++;
    iniciandoGravacaoRef.current=false;
    const recorder=gravadorRef.current;
    if(recorder){
      recorder.onstop=null;recorder.ondataavailable=null;recorder.onerror=null;
      if(recorder.state!=="inactive")try{recorder.stop();}catch{}
    }
    capturaRef.current?.getTracks().forEach(t=>t.stop());
    capturaRef.current=null;gravadorRef.current=null;setGravando(false);
  }

  async function alternarGravacao(){
    if(gravando){
      if(gravadorRef.current?.state!=="inactive")gravadorRef.current?.stop();
      return;
    }
    if(!selecionada||enviando||anexando||envioArquivoRef.current||iniciandoGravacaoRef.current)return;
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){
      alert("Este navegador não oferece gravação de áudio.");return;
    }
    const sessao=++sessaoGravacaoRef.current;
    const conversaId=selecionada.id;
    iniciandoGravacaoRef.current=true;
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(sessao!==sessaoGravacaoRef.current||conversaAtualRetomada.current!==conversaId){
        stream.getTracks().forEach(t=>t.stop());return;
      }
      capturaRef.current=stream;
      const mime=["audio/ogg;codecs=opus","audio/mp4"].find(t=>MediaRecorder.isTypeSupported(t))||"";
      if(!mime){
        cancelarGravacao();
        alert("Este navegador grava em um formato ainda não aceito pelo WhatsApp. Use um navegador compatível.");return;
      }
      const recorder=new MediaRecorder(stream,{mimeType:mime});
      const partes:BlobPart[]=[];
      recorder.ondataavailable=e=>{if(e.data.size)partes.push(e.data);};
      recorder.onerror=()=>{
        if(sessao!==sessaoGravacaoRef.current)return;
        cancelarGravacao();alert("Não foi possível concluir a gravação. Grave o áudio novamente.");
      };
      recorder.onstop=()=>{
        if(sessao!==sessaoGravacaoRef.current)return;
        stream.getTracks().forEach(t=>t.stop());capturaRef.current=null;gravadorRef.current=null;
        setGravando(false);
        if(conversaAtualRetomada.current!==conversaId)return;
        const tipo=mime.split(";")[0],ext=tipo==="audio/ogg"?"ogg":"m4a";
        const arquivo=new File(partes,"audio-"+Date.now()+"."+ext,{type:tipo});
        if(arquivo.size)void enviarArquivoChat(arquivo);
      };
      gravadorRef.current=recorder;recorder.start();setGravando(true);
    }catch{
      if(sessao===sessaoGravacaoRef.current){
        cancelarGravacao();
        alert("Não foi possível iniciar a gravação. Verifique a permissão do microfone e tente novamente.");
      }
    }finally{
      if(sessao===sessaoGravacaoRef.current)iniciandoGravacaoRef.current=false;
    }
  }

  async function salvarEdicaoMensagem(){
    if(!selecionada||!editandoMensagem?.id||!String(editandoMensagem.texto||"").trim())return;
    setSalvandoMensagem(true);
    const r=await fetch("/api/whatsapp/mensagens/"+editandoMensagem.id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({texto:String(editandoMensagem.texto).trim()})
    });
    const d=await r.json().catch(()=>({}));
    setSalvandoMensagem(false);
    if(!r.ok){alert(d.erro??"Não foi possível editar a mensagem.");return}
    setEditandoMensagem(null);
    await abrir(selecionada.id);
  }

  async function confirmarExclusaoMensagem(){
    if(!selecionada||!excluindoMensagem?.id)return;
    setSalvandoMensagem(true);
    const r=await fetch("/api/whatsapp/mensagens/"+excluindoMensagem.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    setSalvandoMensagem(false);
    if(!r.ok){alert(d.erro??"Não foi possível excluir a mensagem.");return}
    setExcluindoMensagem(null);
    await abrir(selecionada.id);
  }


  function abrirPagamentoMensagem(m:any){
    setVisualizandoMidia(null);
    setPagamentoMensagem(m);
    setRecebimentoConferido(false);
    setPagamentoForm({valor:"",forma:"PIX",parcelas:"1",data_pagamento:dataPagamentoHoje(),reposicao:Boolean(selecionada?.reposicao)});
  }

  async function registrarPagamentoMensagem(e:FormEvent){
    e.preventDefault();
    if(!pagamentoMensagem?.id||!recebimentoConferido)return;
    setSalvandoPagamento(true);
    const valor=moedaInputParaNumero(pagamentoForm.valor);
    const r=await fetch("/api/whatsapp/mensagens/"+pagamentoMensagem.id+"/pagamento",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({valor,data_pagamento:pagamentoForm.data_pagamento,forma:pagamentoForm.forma,parcelas:pagamentoForm.forma==="CARTAO"?Number(pagamentoForm.parcelas):null,recebimento_conferido:recebimentoConferido,reposicao:pagamentoForm.reposicao})
    });
    const d=await r.json().catch(()=>({}));
    setSalvandoPagamento(false);
    if(!r.ok){
      alert(d.erro??"Não foi possível registrar o pagamento.");
      return;
    }
    setPagamentoMensagem(null);
    await abrir(selecionada.id);
    alert(
      (d.convertido_em_venda?"Orçamento convertido em venda. ":"")+
      "Pagamento de R$ "+Number(d.valor||valor).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+
      " registrado na venda #"+d.numero+"."
    );
  }


  async function carregarPerfilStatus(){
    const r=await fetch("/api/whatsapp/perfil/status",{cache:"no-store"});
    const d=await r.json().catch(()=>({ok:false,state:"INDISPONIVEL"}));
    setPerfilStatus(d);
    return d;
  }

  useEffect(()=>{
    const observar=(event:Event)=>{
      const detail=(event as CustomEvent).detail;
      if(detail?.available)setFotoExibida(true);
    };
    window.addEventListener("fdc-profile-photo-available",observar);
    return ()=>window.removeEventListener("fdc-profile-photo-available",observar);
  },[]);

  async function abrirConexaoFotos(){
    setModalFotos(true);
    await carregarPerfilStatus();
  }

  async function limparSessaoFotos(){
    if(!window.confirm("Limpar a sessão salva do What's App Web e iniciar um novo pareamento?"))return;
    const r=await fetch("/api/whatsapp/perfil/parear",{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível limpar a sessão.");return}
    setQrNonce(Date.now());
    setPerfilStatus({ok:true,state:"INATIVO",ready:false,restoring:false,savedSession:false,needsPairing:true,hasQr:false});
  }

  async function gerarQrWhatsapp(){
    setGerandoQr(true);
    setQrNonce(Date.now());
    const r=await fetch("/api/whatsapp/perfil/parear",{method:"POST",cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    setGerandoQr(false);
    if(!r.ok){alert(d.erro??"Não foi possível abrir o What's App Web.");return}
    setQrNonce(Date.now());
    await carregarPerfilStatus();
  }

  useEffect(()=>{
    if(!modalFotos)return;
    let ativo=true;
    const atualizar=async()=>{
      const r=await fetch("/api/whatsapp/perfil/status",{cache:"no-store"});
      const d=await r.json().catch(()=>({ok:false,state:"INDISPONIVEL"}));
      if(ativo)setPerfilStatus(d);
    };
    atualizar();
    const timer=setInterval(atualizar,3000);
    return ()=>{ativo=false;clearInterval(timer)};
  },[modalFotos]);

  async function atualizarEstadoIaColetiva(){
    const r=await fetch("/api/whatsapp/automacao/desligar-todas",{cache:"no-store"});
    if(r.ok){const d=await r.json();setEstadoIaColetiva(d);}
  }
  async function alternarIaTodasConversas(){
    if(salvandoIaColetiva)return;
    const ligar=!estadoIaColetiva?.todasLigadas;
    const aviso=ligar
      ?"Ligar a IA em TODAS as conversas existentes? Isso permite respostas automáticas para todos esses clientes quando Chave Geral e Atendimento por IA estiverem ativos. As conversas novas continuarão iniciando com IA desligada."
      :"Desligar a IA em TODAS as conversas existentes? Nenhum dado será apagado.";
    if(!window.confirm(aviso))return;
    setSalvandoIaColetiva(true);
    try{
      const r=await fetch("/api/whatsapp/automacao/desligar-todas",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({confirmacao:ligar?"LIGAR_IA_EM_TODAS_AS_CONVERSAS":"DESLIGAR_IA_DE_TODAS_AS_CONVERSAS"})
      });
      const d=await r.json().catch(()=>({}));
      if(!r.ok){alert(d.erro||"Falha ao alterar a IA das conversas.");return;}
      await atualizarEstadoIaColetiva();
      await carregarConversas();
      if(selecionada?.id)await abrir(selecionada.id);
    }finally{setSalvandoIaColetiva(false);}
  }

  async function alternarIaDinamica(){
    if(!config||alterandoIaDinamica)return;
    const novoEstado=config.ia_24h===false;
    setAlterandoIaDinamica(true);
    const r=await fetch("/api/whatsapp/configuracao",{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...config,ia_24h:novoEstado})
    });
    const d=await r.json().catch(()=>({}));
    setAlterandoIaDinamica(false);
    if(!r.ok){alert(d.erro??"Não foi possível alterar as respostas inteligentes da IA.");return}
    const cfg=await fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(x=>x.json());
    setConfig(cfg);
  }

  async function alternarAutomacaoGeral(){
    if(!config||alterandoAutomacao)return;
    const novoEstado=config.automacao_ativa===false;
    const mensagem=novoEstado
      ?"Ativar todas as respostas automáticas e a IA do What's App?"
      :"Desativar todas as respostas automáticas e a IA? As mensagens continuarão chegando e o envio manual continuará funcionando.";
    if(!window.confirm(mensagem))return;

    setAlterandoAutomacao(true);
    const r=await fetch("/api/whatsapp/configuracao",{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...config,automacao_ativa:novoEstado})
    });
    const d=await r.json().catch(()=>({}));
    setAlterandoAutomacao(false);
    if(!r.ok){alert(d.erro??"Não foi possível alterar a automação.");return}

    const cfg=await fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(x=>x.json());
    setConfig(cfg);
  }

  async function atualizarControleAutomacao(campo:string,valor:boolean){
    if(!config||salvandoAutomacao)return;
    setSalvandoAutomacao(true);
    const r=await fetch("/api/whatsapp/configuracao",{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...config,[campo]:valor,...(campo==="automacao_ativa"&&valor?{mensagens_automaticas_ativas:false,followups_ativos:false}:{})})
    });
    const d=await r.json().catch(()=>({}));
    setSalvandoAutomacao(false);
    if(!r.ok){alert(d.erro??"Não foi possível alterar a automação.");return}
    const cfg=await fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(x=>x.json());
    setConfig(cfg);
  }

  async function atualizarAtendimentoIa(valor:boolean){
    if(!config||salvandoAutomacao)return;
    if(valor&&config.automacao_ativa!==true){alert("Ative a Chave Geral primeiro.");return;}
    setSalvandoAutomacao(true);
    try{
      const r=await fetch("/api/whatsapp/configuracao",{
        method:"PUT",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...config,ia_24h:valor,fluxo_ia_ativo:valor,
          mensagens_automaticas_ativas:false,followups_ativos:false})
      });
      const d=await r.json().catch(()=>({}));
      if(!r.ok){alert(d.erro||"Falha ao atualizar atendimento por IA.");return;}
      const cfg=await fetch("/api/whatsapp/configuracao",{cache:"no-store"}).then(x=>x.json());
      setConfig(cfg);
    }finally{setSalvandoAutomacao(false);}
  }

  async function testarIntegracao(){
    setTestando(true);
    const r=await fetch("/api/whatsapp/diagnostico",{method:"POST",cache:"no-store"});
    const d=await r.json().catch(()=>({ok:false,erro:"Falha ao testar integração."}));
    setDiagnostico(d);
    setTestando(false);
  }

  async function recarregarEtiquetas(){
    const r=await fetch("/api/whatsapp/etiquetas",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    setEtiquetas(d.etiquetas??[]);
  }

  function abrirEtiquetas(){
    setEditandoEtiqueta(null);
    setNovaEtiqueta({nome:"",cor:"#2563EB"});
    setModalEtiquetas(true);
  }

  async function criarEtiqueta(e?:FormEvent){
    e?.preventDefault();
    if(!novaEtiqueta.nome.trim())return;
    setSalvandoEtiqueta(true);
    const r=await fetch("/api/whatsapp/etiquetas",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({nome:novaEtiqueta.nome.trim(),cor:novaEtiqueta.cor})
    });
    const d=await r.json().catch(()=>({}));
    setSalvandoEtiqueta(false);
    if(!r.ok){alert(d.erro??"Não foi possível criar a etiqueta.");return}
    setNovaEtiqueta({nome:"",cor:"#2563EB"});
    await recarregarEtiquetas();
  }

  function iniciarEdicaoEtiqueta(etiqueta:any){
    setEditandoEtiqueta({id:etiqueta.id,nome:etiqueta.nome,cor:etiqueta.cor||"#64748B"});
  }

  async function salvarEdicaoEtiqueta(){
    if(!editandoEtiqueta?.nome?.trim())return;
    setSalvandoEtiqueta(true);
    const r=await fetch("/api/whatsapp/etiquetas",{
      method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        id:editandoEtiqueta.id,
        nome:editandoEtiqueta.nome.trim(),
        cor:editandoEtiqueta.cor
      })
    });
    const d=await r.json().catch(()=>({}));
    setSalvandoEtiqueta(false);
    if(!r.ok){alert(d.erro??"Não foi possível atualizar a etiqueta.");return}
    setEditandoEtiqueta(null);
    await recarregarEtiquetas();
    await carregarConversas();
    if(selecionada?.id)await abrir(selecionada.id);
  }

  async function apagarEtiqueta(etiqueta:any){
    if(!await confirmarExclusao('Apagar a etiqueta "'+etiqueta.nome+'"? Ela será removida de todos os clientes.'))return;
    const r=await fetch("/api/whatsapp/etiquetas",{
      method:"DELETE",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id:etiqueta.id})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível apagar a etiqueta.");return}
    if(filtroEtiqueta===etiqueta.id)setFiltroEtiqueta("");
    if(editandoEtiqueta?.id===etiqueta.id)setEditandoEtiqueta(null);
    await recarregarEtiquetas();
    await carregarConversas();
    if(selecionada?.id)await abrir(selecionada.id);
  }

  async function alternarEtiqueta(etiquetaId:string){
    if(!selecionada)return;
    const atuais=(selecionada.etiquetas??[]).map((e:any)=>e.id);
    const clicada=etiquetas.find((e:any)=>e.id===etiquetaId);
    const etapas=new Set([
      "GERAR ORÇAMENTO","EM NEGOCIAÇÃO","LAYOUT EM DESENVOLVIMENTO",
      "EM PRODUÇÃO","NA LOJA PARA RETIRADA","MATERIAL ENTREGUE","REPOSIÇÃO","AGUARDANDO PAGAMENTO","PEDIDO CONCLUIDO","CANCELADO"
    ]);
    const jaAtiva=atuais.includes(etiquetaId);
    let ids:string[];
    if(jaAtiva){
      ids=atuais.filter((id:string)=>id!==etiquetaId);
    }else if(clicada&&etapas.has(String(clicada.nome||"").toUpperCase())){
      const idsEtapas=new Set(
        etiquetas.filter((e:any)=>etapas.has(String(e.nome||"").toUpperCase())).map((e:any)=>e.id)
      );
      ids=[...atuais.filter((id:string)=>!idsEtapas.has(id)),etiquetaId];
    }else{
      ids=[...atuais,etiquetaId];
    }
    const r=await fetch("/api/whatsapp/conversas/"+selecionada.id,{
      method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({etiqueta_ids:ids})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      alert(d.erro??"Não foi possível alterar a etiqueta.");
      return;
    }
    if(d.aviso_material && !d.aviso_material.ok){
      alert("Etiqueta aplicada, mas o aviso não foi confirmado: "+(d.aviso_material.error||d.aviso_material.reason||"verifique o atendimento."));
    }
    await abrir(selecionada.id);
  }

  const [modalPedidos,setModalPedidos]=useState(false);
  const [trocandoPedido,setTrocandoPedido]=useState(false);
  const [erroPedido,setErroPedido]=useState("");
  async function selecionarPedidoAtual(processoId:string,abrirPagina=false){
    if(!selecionada||trocandoPedido||!processoId)return;
    const conversaId=selecionada.id;
    const pedido=(selecionada.pedidos||[]).find((p:any)=>p.id===processoId);
    setTrocandoPedido(true);setErroPedido("");
    try{
      if(processoId!==selecionada.processo_id){
        const r=await fetch("/api/whatsapp/conversas/"+conversaId+"/pedidos",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({processo_id:processoId,processo_anterior_id:selecionada.processo_id||null})});
        const d=await r.json();if(!r.ok)throw Error(d.erro||"Não foi possível selecionar o pedido.");
        if(conversaAtualRetomada.current!==conversaId)return;
        setRespondendo(null);await abrir(conversaId);
      }
      setModalPedidos(false);
      if(abrirPagina&&pedido)window.location.href=(pedido.fase==="ORCAMENTO"?"/orcamentos":pedidoEmConcluidos(pedido.status)?"/concluidos":"/vendas")+"?processo="+encodeURIComponent(processoId);
    }catch(e:any){setErroPedido(e.message||"Não foi possível confirmar a seleção. Atualize a conversa.");}
    finally{setTrocandoPedido(false);}
  }
  function gerarOrcamentoDaConversa(){
    if(!selecionada)return;
    window.location.href="/orcamentos?conversa="+encodeURIComponent(selecionada.id)+"&novo=1";
  }

  async function editarNomeCliente(){
    if(!selecionada)return;
    const atual=selecionada.cliente_nome||selecionada.nome||"";
    const nome=window.prompt("Nome do cliente:",atual);
    if(!nome?.trim())return;
    const r=await fetch("/api/whatsapp/conversas/"+selecionada.id,{
      method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({cliente_nome:nome.trim()})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível alterar o nome.");return}
    await abrir(selecionada.id);
  }


  function dataLocalInput(data:any,hora="09:00"){
    if(!data)return "";
    const s=String(data).slice(0,10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s)?s+"T"+hora:"";
  }

  function abrirEventoConversa(tipoInicial="CONTATO"){
    if(!selecionada)return;
    const nome=selecionada.cliente_nome||selecionada.nome||"Cliente";
    const pedido=selecionada.processo_numero?" #"+selecionada.processo_numero:"";
    const tipo=tipoInicial;
    const titulo=tipo==="ENTREGA"
      ?"Entrega"+pedido+" - "+nome
      :tipo==="LEMBRETE"
        ?"Lembrete - "+nome
        :"Contato - "+nome;
    const dataInicio=tipo==="ENTREGA"&&selecionada.data_prevista_entrega
      ?dataLocalInput(selecionada.data_prevista_entrega,"12:00")
      :"";
    setEventoForm({tipo,titulo,data_inicio:dataInicio,descricao:""});
    setModalEvento(true);
  }

  function mudarTipoEvento(tipo:string){
    const nome=selecionada?.cliente_nome||selecionada?.nome||"Cliente";
    const pedido=selecionada?.processo_numero?" #"+selecionada.processo_numero:"";
    const titulo=tipo==="ENTREGA"
      ?"Entrega"+pedido+" - "+nome
      :tipo==="LEMBRETE"
        ?"Lembrete - "+nome
        :tipo==="OUTRO"
          ?"Evento - "+nome
          :"Contato - "+nome;
    const dataInicio=tipo==="ENTREGA"&&selecionada?.data_prevista_entrega
      ?dataLocalInput(selecionada.data_prevista_entrega,"12:00")
      :eventoForm.data_inicio;
    setEventoForm((v:any)=>({...v,tipo,titulo,data_inicio:dataInicio}));
  }

  async function salvarEventoConversa(e:FormEvent){
    e.preventDefault();
    if(!selecionada||!eventoForm.titulo.trim()||!eventoForm.data_inicio)return;
    setSalvandoEvento(true);
    const inicio=new Date(eventoForm.data_inicio);
    const r=await fetch("/api/calendario",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        titulo:eventoForm.titulo.trim(),
        tipo:eventoForm.tipo,
        data_inicio:inicio.toISOString(),
        descricao:String(eventoForm.descricao||"").trim()||null,
        cliente_id:selecionada.cliente_id||null,
        processo_id:selecionada.processo_id||null,
        origem:"WHATSAPP"
      })
    });
    const d=await r.json().catch(()=>({}));
    setSalvandoEvento(false);
    if(!r.ok){alert(d.erro??"Não foi possível criar o evento.");return}
    setModalEvento(false);
    alert("Evento criado na agenda.");
  }

  const [reiniciandoContexto,setReiniciandoContexto]=useState(false);
  const [avisoContexto,setAvisoContexto]=useState("");
  async function reiniciarContexto(){
    if(!selecionada?.id||reiniciandoContexto)return;
    if(!window.confirm("Reiniciar somente o contexto da IA desta conversa? As mensagens, o cliente e os orçamentos serão preservados. Nenhuma mensagem será enviada."))return;
    setReiniciandoContexto(true);setAvisoContexto("");
    try{
      const r=await fetch("/api/whatsapp/conversas/"+selecionada.id,{
        method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({reiniciar_contexto_ia:true})
      });
      const d=await r.json();
      if(!r.ok)throw Error(d.erro||"Falha ao reiniciar o contexto.");
      await abrir(selecionada.id);
      setAvisoContexto("Contexto reiniciado. Envie uma nova mensagem.");
    }catch(error:any){setAvisoContexto(error?.message||"Falha ao reiniciar contexto.");}
    finally{setReiniciandoContexto(false);}
  }

  async function modo(modo_atendimento:string){
    if(!selecionada)return;
    if(modo_atendimento==="IA"&&
      !window.confirm("Ligar a IA nesta conversa e ler o histórico agora? Se houver uma mensagem pendente de orçamento, ela enviará a próxima pergunta ou confirmação do fluxo."))return;
    const resposta=await fetch("/api/whatsapp/conversas/"+selecionada.id,{
      method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        modo_atendimento,
        retomar_historico:modo_atendimento==="IA",
        status_atendimento:modo_atendimento==="AGUARDANDO"?"AGUARDANDO_HUMANO":"ABERTO",
        aguardando_humano:modo_atendimento==="AGUARDANDO",
        motivo_humano:modo_atendimento==="AGUARDANDO"?"IA desligada manualmente":null
      })
    });
    if(!resposta.ok){
      const erro=await resposta.json().catch(()=>({}));
      alert(erro.erro||"Não foi possível alterar a IA desta conversa.");
      return;
    }
    const resultado=await resposta.json().catch(()=>({}));
    if(resultado.retomada)setAvisoContexto(resultado.retomada.enviada?"IA retomada: próximo bloco publicado enviado.":resultado.retomada.motivo);
    await abrir(selecionada.id);
  }

  async function alterarResponsavel(acao:string){
    if(!selecionada||salvandoResponsavel)return;
    if(acao==="transferir"&&!destinoResponsavel)return;
    setSalvandoResponsavel(true);
    try{
      const r=await fetch("/api/whatsapp/conversas/"+selecionada.id+"/responsavel",{
        method:"PUT",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({acao,versao:selecionada.responsavel_versao??0,responsavel_id:destinoResponsavel||null})
      });
      const d=await r.json().catch(()=>({}));
      if(!r.ok)alert(d.erro||"Não foi possível alterar o responsável.");
      setDestinoResponsavel("");
      await abrir(selecionada.id);
    }catch{alert("Falha de conexão. Atualize a conversa antes de tentar novamente.");}
    finally{setSalvandoResponsavel(false);}
  }
  function mudarAba(valor:"ORCAMENTOS"|"ANDAMENTO"|"TODAS"){
    if(valor===abaAtendimento)return;
    revisaoLista.current++;
    setAbaAtendimento(valor);
    setConversas([]);setPaginaConversas(1);setTemMaisConversas(false);
    setSelecionada(null);setMensagens([]);setConversaMobileAberta(false);
    setErroConversas("");setContagemAtendimento({});setAvisoAba("");
  }
  async function moverConversaDeAba(destino:"ANDAMENTO"|"ORCAMENTOS"){
    if(!selecionada?.id||movendoAba||!["ANDAMENTO","ORCAMENTOS"].includes(destino))return;
    const conversa=selecionada;
    if(conversa.aba_atendimento===destino)return;
    setMovendoAba(true);
    try{
      const r=await fetch("/api/whatsapp/conversas/"+conversa.id+"/aba",{
        method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({aba_atendimento:destino})
      });
      const d=await r.json().catch(()=>({}));
      if(!r.ok){alert(d.erro||"Não foi possível mover a conversa.");return;}
      revisaoLista.current++;
      if(abaAtendimento==="TODAS"){
        setConversas(lista=>lista.map(c=>c.id===conversa.id?{...c,aba_atendimento:destino}:c));
        setSelecionada((atual:any)=>atual?.id===conversa.id?{...atual,aba_atendimento:destino}:atual);
      }else{
        setConversas(lista=>lista.filter(c=>c.id!==conversa.id));
        setSelecionada(null);setMensagens([]);setConversaMobileAberta(false);
      }
      setAvisoAba("Conversa movida para "+(destino==="ANDAMENTO"?"Andamento":"Orçamentos")+".");
      await carregarConversas();
    }catch{alert("Falha de conexão. Confira a aba da conversa antes de tentar novamente.");}
    finally{setMovendoAba(false);}
  }
  function mudarFiltroResponsavel(valor:string){
    revisaoLista.current++;
    setConversas([]);setPaginaConversas(1);setTemMaisConversas(false);
    setFiltroResponsavel(valor);
  }

  return <AppShell title="Painel de Controle">
    <main className={"content standalone bs-page whatsapp-page"+(conversaMobileAberta?" wa-mobile-in-chat":"")}>
      <div className="page-head bs-page-head">
        <div>
          <h1>What's App</h1>
          <p className="muted">IA 24h · Seg–Sex 08:00–18:00 · Sáb 08:00–14:00</p>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>



          <button className="button-secondary" onClick={()=>{setModalPreservacao(true);void carregarPreservacao();}} data-ui-action="neutral">Histórico{preservacao?.alertas?.length?' ⚠':''}</button>
          <button className="button-secondary" onClick={()=>setModalComandos(true)} data-ui-action="neutral">Comandos</button>
          <button className="button-secondary" onClick={abrirEtiquetas} data-ui-action="neutral">Etiqueta</button>
          <button className="button-secondary" onClick={abrirCatalogo} data-ui-action="neutral">Catálogo</button>

          <button className="button-secondary" onClick={()=>{setModalAutomacao(true);atualizarEstadoIaColetiva();}} data-ui-action="neutral">Automação</button>
        </div>
      </div>

      {diagnostico?<div className={"wa-diagnostic "+(diagnostico.ok?"ok":"warn")}>
        <strong>{diagnostico.ok?"Integração validada":"Integração precisa de atenção"}</strong>
        <span>Meta: {diagnostico.meta?.ok?"OK":diagnostico.meta?.erro||"falhou"}</span>
        <span>Número: {diagnostico.meta?.display_phone_number||"-"}</span>
        <span>Webhook da conta real: {diagnostico.meta?.webhook_subscribed?"Inscrito":"Não inscrito"}</span>
        <span>OpenAI: {diagnostico.openai?.ok?"OK ("+diagnostico.openai?.modelo+")":diagnostico.openai?.erro||"falhou"}</span>
        <span>Banco: {diagnostico.banco?.ok?"OK":"falhou"}</span>
        <span>Webhook: {diagnostico.webhook?.verify_token&&diagnostico.webhook?.app_secret?"protegido":"incompleto"}</span>
      </div>:null}

      <div className={"whatsapp-shell wa-resizable"+(detalhesMinimizados?" wa-context-collapsed":"")+(conversaMobileAberta?" wa-mobile-chat-open":"")} style={{"--wa-list-width":larguraLista+"px"} as CSSProperties}>
        <section className="wa-list">
          <div className="wa-list-head">
            <strong>Atendimentos</strong>
            <span>{filtradas.length}</span>
          </div>
          <div className="wa-inbox-tabs" role="tablist" aria-label="Organização dos atendimentos">
            <button type="button" role="tab" aria-selected={abaAtendimento==="TODAS"} disabled={movendoAba} onClick={()=>mudarAba("TODAS")} data-ui-action="neutral">Todos</button>
            <button type="button" role="tab" aria-selected={abaAtendimento==="ANDAMENTO"} disabled={movendoAba} onClick={()=>mudarAba("ANDAMENTO")} data-ui-action="neutral">Andamento</button>
            <button type="button" role="tab" aria-selected={abaAtendimento==="ORCAMENTOS"} disabled={movendoAba} onClick={()=>mudarAba("ORCAMENTOS")} data-ui-action="neutral">Orçamentos</button>
          </div>
          {avisoAba?<div role="status" className="wa-inbox-notice">{avisoAba}</div>:null}
          <div className="wa-search">
            <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Buscar cliente, pedido, equipe, telefone ou mensagem..."/>
            <div className="wa-filters">
              <label style={{display:"block",fontSize:12,marginBottom:6}}>Atendimentos por responsável</label>
              <select aria-label="Filtrar atendimentos por responsável" value={filtroResponsavel} onChange={e=>mudarFiltroResponsavel(e.target.value)} style={{width:"100%",marginBottom:8}}>
                <option value="meus">Meus atendimentos ({contagemAtendimento.meus??0})</option>
                <option value="sem">Aguardando responsável ({contagemAtendimento.sem??0})</option>
                <option value="todos">Todos os atendimentos ({contagemAtendimento.todos??0})</option>
                <optgroup label="Por vendedor · conversas não lidas">{vendedoresAtendimento.map(v=><option key={v.id} value={v.id}>{v.nome} ({v.nao_lidas??0})</option>)}</optgroup>
              </select>
              <div className="wa-filter-row">
                <button type="button" className={somenteNaoLidas?"active":""} onClick={()=>setSomenteNaoLidas(v=>!v)} data-ui-action="neutral">Não lidas ({contagemAtendimento.nao_lidas??0})</button>
                <select value={filtroEtiqueta} onChange={e=>setFiltroEtiqueta(e.target.value)}>
                  <option value="">Todas as etiquetas</option>
                  {etiquetas.map(e=><option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div className="wa-thread-list">
            {filtradas.map(c=><button key={c.id} className={"wa-thread "+(selecionada?.id===c.id?"active":"")} onClick={()=>{setConversaMobileAberta(true);abrir(c.id)}}>
              <AvatarWhatsapp c={c} profileReady={Boolean(perfilStatus?.ready||perfilStatus?.state==="SINCRONIZANDO")}/>
              <div className="wa-thread-main">
                <div><strong>{nomeConversa(c)}</strong><small>{c.ultima_mensagem_em?new Date(c.ultima_mensagem_em).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}):""}</small></div>
                {(c.pedidos_busca??[]).length?<small className="wa-thread-orders" title={c.pedidos_busca.map((p:any)=>"#"+p.numero+(p.equipe_empresa?" · "+p.equipe_empresa:"")).join("\n")}>
                  Pedidos: {c.pedidos_busca.slice(0,3).map((p:any)=>"#"+p.numero).join(" · ")}{c.pedidos_busca.length>3?" · +"+(c.pedidos_busca.length-3):""}
                </small>:null}
                <span>{c.ultima_mensagem==="[SYSTEM]"
  ?"Atualização do atendimento"
  :c.ultima_mensagem==="[UNSUPPORTED]"
    ?"Mensagem não suportada"
    :ocultarAssinaturaVendedor(c.ultima_mensagem)||"Sem mensagens"}</span>
                <small style={{display:"block",color:"#475569"}}>{c.responsavel_nome?"Responsável: "+c.responsavel_nome:"Aguardando responsável"}</small>
                {(c.etiquetas??[]).length?<div className="wa-tag-row">{c.etiquetas.map((e:any)=><b key={e.id} className="wa-tag" style={{"--tag-color":e.cor||"#64748B"} as any}><i/>{e.nome}</b>)}</div>:null}
              </div>
              {Number(c.nao_lidas||0)>0?<b className="wa-unread">{c.nao_lidas}</b>:null}
            </button>)}
            {erroConversas?<div role="alert" className="dashboard-empty">{erroConversas}</div>:null}
            {!erroConversas&&!filtradas.length?<div className="dashboard-empty">Nenhum atendimento nesta aba com os filtros selecionados.</div>:null}
            {temMaisConversas?<button type="button" className="button-secondary" disabled={carregandoMaisConversas} onClick={carregarMaisConversas} style={{width:"100%",marginTop:8}} title={"Carregando atendimentos..."} data-ui-action="neutral">{carregandoMaisConversas?"Carregando...":"Carregar mais"}</button>:null}
          </div>
        </section>

        <div className="wa-list-resizer" role="separator" aria-label="Ajustar largura da lista de conversas" aria-orientation="vertical" tabIndex={0}
          onPointerDown={iniciarRedimensionamento} onPointerMove={moverRedimensionamento}
          onPointerUp={finalizarRedimensionamento} onPointerCancel={finalizarRedimensionamento}
          onKeyDown={e=>{
            if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
              e.preventDefault();
              setLarguraLista(v=>Math.max(240,Math.min(620,v+(e.key==="ArrowRight"?20:-20))));
            }
          }}
          title="Arraste para ajustar a largura das conversas"
        />
        <section className="wa-chat">
          {selecionada?<>
            <header className="wa-chat-head">
              <button type="button" className="wa-mobile-back button-secondary" onClick={()=>{setConversaMobileAberta(false);setDetalhesTablet(false);}} aria-label="Voltar para atendimentos" data-ui-action="neutral">← Atendimentos</button>
              <div>
                <strong>{nomeConversa(selecionada)}</strong>
                <span>{formatPhone(selecionada.wa_id)}{selecionada.processo_numero?" · "+(selecionada.processo_fase==="ORCAMENTO"?"Orçamento #":"Pedido #")+selecionada.processo_numero:""}</span>
              </div>
              <div className="wa-head-actions">
                <button type="button" className="button-secondary danger-link" disabled={preparandoExclusao||excluindoConversaAgora||gravando||enviando||anexando} onClick={prepararExclusaoConversa} title="Excluir esta conversa do sistema e do WhatsApp conectado" data-ui-action="delete">{preparandoExclusao?"Conferindo...":"Excluir"}</button>

                <select className="button-secondary" aria-label="Mover conversa para" value="" disabled={movendoAba}
                  title="Mover esta conversa sem alterar o responsável ou as etiquetas"
                  onChange={e=>moverConversaDeAba(e.target.value as "ANDAMENTO"|"ORCAMENTOS")}>
                  <option value="" disabled>{movendoAba?"Movendo...":"Mover para..."}</option>
                  {abaAtendimento!=="ANDAMENTO"?<option value="ANDAMENTO">Andamento</option>:null}
                  {abaAtendimento!=="ORCAMENTOS"?<option value="ORCAMENTOS">Orçamentos</option>:null}
                </select>
                <button type="button" className="button-secondary wa-tablet-details" aria-controls="wa-client-details" aria-expanded={detalhesTablet} onClick={()=>{setDetalhesMinimizados(false);setDetalhesTablet(true);}} data-ui-action="neutral">Dados do cliente</button>
                {detalhesMinimizados?<button type="button" className="button-secondary wa-desktop-details" aria-controls="wa-client-details" aria-expanded={false} onClick={()=>setDetalhesMinimizados(false)} data-ui-action="neutral">Dados do cliente</button>:null}
                <button type="button" className="wa-process-link" onClick={gerarOrcamentoDaConversa} disabled={trocandoPedido||gravando||enviando||anexando} title="Criar novo orçamento" data-ui-action="add">Novo</button>
                <button type="button" className="button-secondary" onClick={()=>{setErroPedido("");setModalPedidos(true);}} disabled={trocandoPedido} title="Ver pedidos do cliente" data-ui-action="neutral">Pedidos</button>
                <label style={{display:"flex",gap:5,alignItems:"center",fontSize:11}}>Pedido atual
                  <select aria-label="Pedido atual" title="Ao trocar o pedido, a IA fica desligada para preservar cada atendimento." style={{maxWidth:180}} value={selecionada.processo_id||""} disabled={trocandoPedido||gravando||enviando||anexando} onChange={e=>selecionarPedidoAtual(e.target.value)}>
                    {!selecionada.processo_id?<option value="">Sem pedido</option>:null}
                    {(selecionada.pedidos||[]).map((p:any)=><option key={p.id} value={p.id}>#{p.numero} · {p.fase==="ORCAMENTO"?"Orçamento":"Pedido"}{p.equipe_empresa?" · "+p.equipe_empresa:""}</option>)}
                  </select>
                </label>
                {erroPedido?<span role="alert" style={{fontSize:12}}>{erroPedido}</span>:null}
                <button
                  type="button"
                  className="button-secondary"
                  style={{padding:"5px 9px",fontSize:11}}
                  onClick={marcarComoNaoLida}
                  title="Marcar esta conversa como não lida"
                 data-ui-action="neutral">Não lida</button>
                
                {avisoContexto?<span role="status" style={{fontSize:12}}>{avisoContexto}</span>:null}
                <div className="wa-mode" role="group" aria-label="Atendimento por IA">
                <button className={selecionada.modo_atendimento==="IA"?"active":""} aria-pressed={selecionada.modo_atendimento==="IA"} onClick={()=>modo("IA")} data-ui-action="neutral">IA ON</button>
                
                <button className={selecionada.modo_atendimento==="AGUARDANDO"?"active":""} aria-pressed={selecionada.modo_atendimento==="AGUARDANDO"} onClick={()=>modo("AGUARDANDO")} data-ui-action="neutral">IA OFF</button>
                </div>
              </div>
            </header>

            <div className="wa-assignment-bar">
              <div className="wa-assignment-owner"><div className="wa-assignment-summary"><strong>{selecionada.responsavel_nome?"Em atendimento por "+selecionada.responsavel_nome:"Aguardando responsável"}</strong>{selecionada.responsavel_id&&selecionada.responsavel_id!==usuarioAtendimento?<span className="wa-assignment-hint">Para enviar mensagens, receba ou faça a transferência para você.</span>:null}</div></div>
              <div className="wa-assignment-actions">
              {!selecionada.responsavel_id?<button type="button" className="button" disabled={salvandoResponsavel} onClick={()=>alterarResponsavel("assumir")} title={"Assumir atendimento"} data-ui-action="neutral">Assumir</button>:null}
              {selecionada.responsavel_id===usuarioAtendimento?<>
              <button type="button" className="button-secondary" disabled={salvandoResponsavel} onClick={()=>alterarResponsavel("liberar")} data-ui-action="neutral">Devolver à fila</button></>:null}
              <div className="wa-assignment-transfer">
              <select aria-label="Transferir atendimento para vendedor" value={destinoResponsavel} onChange={e=>setDestinoResponsavel(e.target.value)} disabled={salvandoResponsavel}>
                <option value="">Transferir para...</option>
                {vendedoresAtendimento.filter(v=>v.id!==selecionada.responsavel_id).map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}
              </select>
              <button type="button" className="button-secondary" disabled={!destinoResponsavel||salvandoResponsavel} onClick={()=>alterarResponsavel("transferir")} data-ui-action="neutral">{salvandoResponsavel?"Salvando...":"Transferir"}</button>
              </div>
              </div>
            </div>
            {/* Os diagnósticos de IA permanecem registrados internamente. */}
            <div className="wa-messages" ref={mensagensRef}>
              {temMensagensAnteriores?<button type="button" className="button-secondary" disabled={carregandoAnteriores} onClick={carregarMensagensAnteriores} style={{display:"block",margin:"10px auto"}} title={"Carregar mensagens antigas"} data-ui-action="neutral">{carregandoAnteriores?"Carregando...":"Mensagens anteriores"}</button>:null}
              {mensagens.filter(m=>m.tipo!=="EDIT").map(m=>{
                const textoVisivel=textoVisivelMensagem(m.texto,m.tipo,m.direcao==="SAIDA");
                const autor=m.tipo==="SYSTEM"
                  ?"Sistema"
                  :m.origem==="CLIENTE"
                    ?(selecionada.cliente_nome||selecionada.nome||"Cliente")
                    :m.origem==="USUARIO"
                      ?(m.enviado_por_nome||"Equipe")
                      :m.origem==="WHATSAPP_BUSINESS_APP"
                        ?"WhatsApp Business"
                        :"IA / Automação";
                return <div key={m.id} className={"wa-msg "+(m.tipo==="AUDIO"?"wa-msg-audio ":"")+(m.direcao==="SAIDA"?"out":"in")}>
                  {(m.meta_message_id&&m.tipo!=="SYSTEM"&&m.tipo!=="REVOKE")||(m.direcao==="SAIDA"&&m.tipo!=="SYSTEM")?<div className="wa-message-menu">
                    <button type="button" className="wa-message-menu-toggle" aria-label="Ações da mensagem" title="Ações da mensagem" aria-expanded={menuMensagem===m.id} aria-controls={"wa-message-options-"+m.id} onClick={()=>setMenuMensagem(atual=>atual===m.id?null:m.id)} data-ui-icon="true" data-ui-action="neutral">⋮</button>
                    {menuMensagem===m.id?<div className="wa-message-menu-options" id={"wa-message-options-"+m.id}>
                      {m.meta_message_id&&m.tipo!=="SYSTEM"&&m.tipo!=="REVOKE"?<button type="button" onClick={()=>{setMenuMensagem(null);setRespondendo(m);document.querySelector<HTMLTextAreaElement>('.wa-compose textarea')?.focus();}} data-ui-action="neutral">↩ Responder</button>:null}
                      {m.tipo==="TEXT"?<button type="button" onClick={()=>abrirHistoricoMensagem(m.id)} data-ui-action="neutral">◷ Histórico</button>:null}
                      {m.direcao==="SAIDA"&&m.tipo!=="SYSTEM"?<>
                        {m.tipo==="TEXT"?<button type="button" onClick={()=>{setMenuMensagem(null);setEditandoMensagem({id:m.id,texto:textoVisivel||""});}} data-ui-action="neutral">✎ Corrigir</button>:null}
                        <button type="button" className="wa-message-menu-delete" title="Ocultar esta mensagem no sistema" onClick={()=>{setMenuMensagem(null);setExcluindoMensagem({id:m.id,texto:m.texto||m.nome_arquivo||"esta mensagem"});}} data-ui-action="delete">⌫ Excluir</button>
                      </>:null}
                    </div>:null}
                  </div>:null}
                  <small style={{display:"block",fontWeight:700,marginBottom:4,opacity:.72,paddingRight:25}}>{autor}</small>
                  {m.tipo==="IMAGE"?<button
                    type="button"
                    className="wa-media-image-link"
                    onClick={()=>setVisualizandoMidia(m)}
                    title="Visualizar imagem"
                    style={{border:0,padding:0,background:"transparent",cursor:"pointer",display:"block"}}
                   data-ui-action="neutral">
                    <img
                      className="wa-media-image"
                      src={"/api/whatsapp/midia/"+encodeURIComponent(m.id)}
                      alt={textoVisivel||m.nome_arquivo||"Imagem recebida"}
                      loading="lazy"
                      onError={e=>{e.currentTarget.style.display="none";const fallback=e.currentTarget.nextElementSibling as HTMLElement|null;if(fallback)fallback.style.display="block"}}
                    />
                    <span className="wa-media-fallback" style={{display:"none"}}>Imagem indisponível — clique para tentar abrir</span>
                  </button>:null}
                  {m.tipo==="STICKER"?<div className="wa-sticker-wrap">
                    <img
                      className="wa-media-sticker"
                      src={"/api/whatsapp/midia/"+encodeURIComponent(m.id)}
                      alt="Sticker"
                      onError={e=>{e.currentTarget.style.display="none";const f=e.currentTarget.nextElementSibling as HTMLElement|null;if(f)f.style.display="block"}}
                    />
                    <span className="wa-media-fallback" style={{display:"none"}}>Sticker indisponível</span>
                  </div>:null}
                  {m.tipo==="VIDEO"?<video className="wa-media-video" controls preload="metadata" src={"/api/whatsapp/midia/"+encodeURIComponent(m.id)}/>:null}
                  {m.tipo==="AUDIO"?<AudioPlayer src={"/api/whatsapp/midia/"+encodeURIComponent(m.id)}/>:null}
                  {m.tipo==="DOCUMENT"?<a
                    className="wa-media-document"
                    href={"/api/whatsapp/midia/"+encodeURIComponent(m.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{cursor:"pointer"}}
                  >📄 Abrir arquivo</a>:null}
                  {m.recuperacao_origem==="CONFERENCIA_MANUAL_WHATSAPP_WEB"?<small className="muted">Texto conferido e registrado manualmente a partir do WhatsApp Web.</small>:null}
                  {m.tipo==="REVOKE"?<div className="wa-message-text" style={{fontStyle:"italic",opacity:.75}}>Esta mensagem foi apagada.</div>:textoVisivel?<div className="wa-message-text">{renderizarTextoMensagem(textoVisivel)}</div>:null}
                  {m.tipo==="SYSTEM"&&!m.texto?<div>Atualização do atendimento</div>:null}
                  {["UNSUPPORTED","UNKNOWN"].includes(m.tipo)&&!m.texto?<div>
                    <strong>{m.indisponibilidade?.titulo||"Conteúdo indisponível na integração"}</strong>
                    <p>{m.indisponibilidade?.explicacao||"A Meta não disponibilizou o conteúdo desta mensagem."}</p>
                    {m.indisponibilidade?.codigo?<small>Código Meta: {m.indisponibilidade.codigo}</small>:null}
                    <div><button type="button" onClick={()=>recuperarMensagem(m.id)} title={"Recuperar pelo WhatsApp Web"} data-ui-action="neutral">Recuperar mensagem</button> <button type="button" onClick={()=>registrarTextoConferido(m.id)} title={"Registrar texto conferido"} data-ui-action="neutral">Informar texto</button></div>
                  </div>:null}
                  {!m.texto&&!["TEXT","IMAGE","STICKER","VIDEO","AUDIO","DOCUMENT","SYSTEM","UNSUPPORTED","UNKNOWN","REVOKE"].includes(m.tipo)?<div>Tipo de mensagem: {m.tipo}</div>:null}
                  {m.raw_json?.reply_to?<blockquote className="wa-reply-quote">{ocultarAssinaturaVendedor(m.raw_json.reply_to.texto)}</blockquote>:m.raw_json?.context?.id?<blockquote className="wa-reply-quote">{ocultarAssinaturaVendedor(mensagens.find((x:any)=>x.meta_message_id===m.raw_json.context.id)?.texto||"Mensagem original")}</blockquote>:null}

                  <div className="wa-msg-footer">
                    <span className="wa-msg-meta">
                      <time>{new Date(m.criado_em).toLocaleString("pt-BR",{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"2-digit"})}</time>
                      {m.editado_em?<em>editada</em>:null}
                      {m.direcao==="SAIDA" && ["ENVIADA","ENTREGUE","LIDA","FALHA"].includes(String(m.status||"").toUpperCase())?<span role={m.status==="FALHA"?"button":undefined} tabIndex={m.status==="FALHA"?0:undefined} onClick={()=>{if(m.status==="FALHA"&&selecionada?.id)void conferirFalhaRetomada(selecionada.id,m.id,true);}} onKeyDown={e=>{if(m.status==="FALHA"&&["Enter"," "].includes(e.key)){e.preventDefault();void conferirFalhaRetomada(selecionada.id,m.id,true);}}} title={m.status==="FALHA"?"Ver motivo da falha e retomar atendimento":"Status da mensagem: "+String(m.status).toUpperCase()} style={{fontSize:11,opacity:1,color:String(m.status||"").toUpperCase()==="LIDA"?"#53bdeb":String(m.status||"").toUpperCase()==="FALHA"?"#dc2626":"#667781"}}>{({ENVIADA:"✓ Enviada",ENTREGUE:"✓✓ Entregue",LIDA:"✓✓ Lida",FALHA:"⚠ Falha"} as Record<string,string>)[String(m.status).toUpperCase()]}</span>:null}
                    </span>

                  </div>
                </div>
              })}
              {!mensagens.length?<div className="dashboard-empty">Sem mensagens nesta conversa.</div>:null}
            </div>

            {respondendo?<div className="wa-reply-preview"><div><strong>Respondendo à mensagem</strong><p>{ocultarAssinaturaVendedor(respondendo.texto||respondendo.nome_arquivo||"["+respondendo.tipo+"]").slice(0,300)}</p></div><button type="button" aria-label="Cancelar resposta" onClick={()=>setRespondendo(null)} data-ui-icon="true" data-ui-action="neutral">×</button></div>:null}
            {erroImagemColada?<div className="wa-paste-error" role="alert">{erroImagemColada}</div>:null}
            {imagemColada?.conversaId===selecionada.id?<div className="wa-paste-preview" role="region" aria-label="Imagem pronta para enviar">
              {previewImagemColada?<img src={previewImagemColada} alt="Prévia da imagem colada"/>:null}
              <div><strong>Imagem pronta para enviar</strong><span>Adicione uma legenda, se quiser. Enter envia; Shift+Enter quebra a linha.</span></div>
              <button type="button" className="button-secondary" aria-label="Remover imagem colada" disabled={anexando} onClick={async()=>{if(await confirmarExclusao("Remover a imagem anexada antes do envio?")){setImagemColada(null);setErroImagemColada("");}}} data-ui-icon="true" data-ui-action="delete">✕</button>
            </div>:null}
            <form className="wa-compose" onSubmit={enviar} onPaste={colarImagemChat}>
              <input ref={arquivoChatRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf,.doc,.docx,.xlsx" style={{display:"none"}} onChange={e=>{const arquivo=e.target.files?.[0];if(arquivo)void enviarArquivoChat(arquivo);}}/>
              <button type="button" className="button-secondary" title="Adicionar foto, vídeo ou documento" aria-label="Adicionar arquivo" disabled={anexando||gravando||enviando||Boolean(imagemColada)} onClick={()=>arquivoChatRef.current?.click()} style={{fontSize:22,padding:"5px 13px"}} data-ui-icon="true" data-ui-action="add">+</button>
              <textarea rows={1} aria-label="Digite uma mensagem" value={texto} disabled={anexando||enviando} onChange={e=>setTexto(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(!enviando&&!anexando&&!gravando&&(texto.trim()||imagemColada?.conversaId===selecionada.id))e.currentTarget.form?.requestSubmit();}}} placeholder={imagemColada?"Adicione uma legenda (opcional)...":"Digite uma mensagem..."} />
              <button type="button" className="button-secondary" title={gravando?"Parar e enviar áudio":"Gravar áudio"} aria-label={gravando?"Parar gravação":"Gravar áudio"} disabled={anexando||enviando||Boolean(imagemColada)} onClick={()=>void alternarGravacao()} data-ui-action="neutral">{gravando?"■ Parar":"🎙"}</button>
              <button className="primary" disabled={enviando||anexando||gravando||(!texto.trim()&&imagemColada?.conversaId!==selecionada.id)} data-ui-action="neutral">{enviando||anexando?"Enviando...":"Enviar"}</button>
            </form>
          </>:<div className="wa-empty-chat"><strong>Selecione uma conversa</strong><span>As mensagens aparecerão aqui.</span></div>}
        </section>

        {detalhesTablet?<button type="button" className="wa-tablet-backdrop" aria-label="Fechar dados do cliente" onClick={()=>setDetalhesTablet(false)}/>:null}
        <aside id="wa-client-details" className={"wa-context "+(detalhesTablet?"is-tablet-open":"")+(detalhesMinimizados?" is-minimized":"")}>
          <div className="wa-context-heading"><h3>Cliente</h3><button type="button" className="button-secondary wa-context-minimize" aria-label="Minimizar informações do cliente" aria-controls="wa-client-details" aria-expanded={true} onClick={()=>{setDetalhesMinimizados(true);setDetalhesTablet(false);}} data-ui-action="neutral">Minimizar <span aria-hidden="true">−</span></button></div>
          {selecionada?<>
            <div className="wa-context-block">
              <div className="wa-client-card">
                <AvatarWhatsapp c={selecionada} large profileReady={Boolean(perfilStatus?.ready||perfilStatus?.state==="SINCRONIZANDO")}/>
                <strong>{nomeConversa(selecionada)}</strong>
              </div>
              <button type="button" className="button-secondary wa-edit-name" onClick={editarNomeCliente} data-ui-action="neutral">Editar Nome</button>
              <span>{formatPhone(selecionada.whatsapp||selecionada.wa_id)}</span>
              {selecionada.email?<span>{selecionada.email}</span>:null}
            </div>

            <div className="wa-context-block">
              <h3>Etiquetas</h3>
              <div className="wa-tag-picker" style={{display:"flex",flexWrap:"wrap",gap:4}}>
                {etiquetas.map(e=>{
                  const ativa=(selecionada.etiquetas??[]).some((x:any)=>x.id===e.id);
                  return <button
                    key={e.id}
                    type="button"
                    className={ativa?"active":""}
                    style={{"--tag-color":e.cor||"#64748B",padding:"3px 7px",fontSize:10,minHeight:24,lineHeight:1.05,flex:"0 0 auto",whiteSpace:"nowrap"} as any}
                    onClick={()=>alternarEtiqueta(e.id)}
                   data-ui-action="neutral"><i/>{e.nome}</button>
                })}
                {!etiquetas.length?<span>Nenhuma etiqueta criada.</span>:null}
              </div>
            </div>

            <div className="wa-context-block">
              <h3>{selecionada.processo_fase==="ORCAMENTO"?"Orçamento":"Pedido"}</h3>
              {selecionada.processo_numero?<>
                <strong>#{selecionada.processo_numero}</strong>
                <span>{selecionada.equipe_empresa||"Sem equipe"}</span>
                <span>Status: {selecionada.processo_status||"-"}</span>
                <span>Financeiro: {selecionada.status_financeiro||"-"}</span>
              </>:<span>Nenhum pedido vinculado.</span>}
            </div>

            {selecionada.aguardando_humano?<div className="wa-context-block">
              <h3>Fila humana</h3>
              <strong>Aguardando atendimento</strong>
              {selecionada.motivo_humano?<span>{selecionada.motivo_humano}</span>:null}
            </div>:null}

            <div className="wa-context-block">
              <h3>Resumo da IA</h3>
              <p>{selecionada.resumo_ia||"A IA ainda não gerou um resumo desta conversa."}</p>
            </div>

            <div className="wa-context-block">
              <h3>Dados coletados</h3>
              {selecionada.dados_coletados&&Object.keys(selecionada.dados_coletados).length
                ?Object.entries(selecionada.dados_coletados).filter(([k])=>!k.startsWith("__")).map(([k,v])=><div className="wa-data-row" key={k}><span>{k.replaceAll("_"," ")}</span><strong style={{whiteSpace:"pre-line"}}>{formatarDadoColetado(v)}</strong></div>)
                :<span>Nenhum dado estruturado ainda.</span>}
            </div>
          </>:<div className="dashboard-empty">Dados do cliente e do pedido aparecerão aqui.</div>}
        </aside>
      </div>
      {retomadaAtendimento?<RetomarAtendimentoModal ocupado={retomandoAtendimento} erro={erroRetomada} aviso={avisoRetomada} onCancelar={()=>{if(!retomandoAtendimento)setRetomadaAtendimento(null);}} onRetomar={retomarAtendimento}/>:null}

      {modalPedidos&&selecionada?<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!trocandoPedido)setModalPedidos(false);}}>
        <div className="modal wa-orders-modal" role="dialog" aria-modal="true" aria-labelledby="pedidos-cliente-titulo" onKeyDown={e=>{if(e.key==="Escape"&&!trocandoPedido)setModalPedidos(false);}}>
          <div className="modal-head">
            <div><h2 id="pedidos-cliente-titulo">Pedidos do cliente</h2><p className="muted">{selecionada.cliente_nome||selecionada.nome||"Cliente"} · {(selecionada.pedidos||[]).length} {(selecionada.pedidos||[]).length===1?"registro":"registros"}</p></div>
            <button type="button" className="modal-close" disabled={trocandoPedido} onClick={()=>setModalPedidos(false)} aria-label="Fechar pedidos" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>
          <div className="wa-orders-scroll">
            {(selecionada.pedidos||[]).length?<table className="wa-orders-table">
              <thead><tr><th>Número</th><th>Tipo</th><th>Equipe</th><th>Status</th><th>Ações</th></tr></thead>
              <tbody>{selecionada.pedidos.map((p:any)=><tr key={p.id} className={p.id===selecionada.processo_id?"wa-order-current":""}>
                <td><span className="wa-order-number"><strong>#{p.numero}</strong>{p.id===selecionada.processo_id?<small className="wa-order-current-badge">Atual</small>:null}</span></td>
                <td>{p.fase==="ORCAMENTO"?"Orçamento":"Pedido"}</td>
                <td className="wa-order-team">{p.equipe_empresa||"—"}</td>
                <td><span className="wa-order-status">{etapaPorStatus(p.status)?.etiqueta||(p.status==="AGUARDANDO_CLIENTE"?"AGUARDANDO PAGAMENTO":"EM NEGOCIAÇÃO")}</span></td>
                <td><div className="wa-order-actions">
                  <button type="button" className="button-secondary wa-order-action" disabled={trocandoPedido||gravando||enviando||anexando} onClick={()=>selecionarPedidoAtual(p.id,true)} data-ui-action="neutral">Abrir</button>
                  <a className="button-secondary wa-order-action" href={"/api/orcamentos/"+p.id+"/pdf"} target="_blank" rel="noopener noreferrer" title={"Ver PDF #"+p.numero} data-ui-action="neutral">Ver PDF</a>
                  {p.id!==selecionada.processo_id?<button type="button" className="button-secondary wa-order-action" disabled={trocandoPedido||gravando||enviando||anexando} onClick={()=>selecionarPedidoAtual(p.id)} data-ui-action="neutral">Selecionar</button>:null}
                </div></td>
              </tr>)}</tbody>
            </table>:<div className="dashboard-empty">Nenhum pedido cadastrado.</div>}
          </div>
          {erroPedido?<p role="alert" className="login-error wa-orders-error">{erroPedido}</p>:null}
          <div className="modal-footer"><button type="button" className="button-secondary" disabled={trocandoPedido} onClick={()=>setModalPedidos(false)} data-ui-action="neutral">Fechar</button><button type="button" className="primary" disabled={trocandoPedido||gravando||enviando||anexando} onClick={gerarOrcamentoDaConversa} data-ui-action="add">Novo orçamento</button></div>
        </div>
      </div>:null}

      {modalEtiquetas?<div className="modal-backdrop" onMouseDown={()=>setModalEtiquetas(false)}>
        <div className="modal wa-tags-modal" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head">
            <div>
              <h2>Gerenciar Etiquetas</h2>
              <p className="muted">Crie, renomeie, altere as cores ou apague etiquetas usadas nos atendimentos.</p>
            </div>
            <button onClick={()=>setModalEtiquetas(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <form className="wa-tag-create" onSubmit={criarEtiqueta}>
            <label>
              <span>Nova etiqueta</span>
              <input
                value={novaEtiqueta.nome}
                onChange={e=>setNovaEtiqueta(v=>({...v,nome:e.target.value}))}
                placeholder="Nome da etiqueta"
              />
            </label>
            <label className="wa-color-field">
              <span>Cor</span>
              <div>
                <input
                  type="color"
                  value={novaEtiqueta.cor}
                  onChange={e=>setNovaEtiqueta(v=>({...v,cor:e.target.value}))}
                  aria-label="Cor da nova etiqueta"
                />
                <code>{novaEtiqueta.cor.toUpperCase()}</code>
              </div>
            </label>
            <button type="submit" className="primary" disabled={salvandoEtiqueta||!novaEtiqueta.nome.trim()} data-ui-action="add">
              {salvandoEtiqueta?"Salvando...":"+ Adicionar"}
            </button>
          </form>

          <div className="wa-tag-manager-list">
            {etiquetas.map(etiqueta=>{
              const editando=editandoEtiqueta?.id===etiqueta.id;
              return <div className="wa-tag-manager-row" key={etiqueta.id}>
                {editando?<>
                  <div className="wa-tag-manager-edit">
                    <input
                      value={editandoEtiqueta.nome}
                      onChange={e=>setEditandoEtiqueta((v:any)=>({...v,nome:e.target.value}))}
                    />
                    <div className="wa-color-inline">
                      <input
                        type="color"
                        value={editandoEtiqueta.cor}
                        onChange={e=>setEditandoEtiqueta((v:any)=>({...v,cor:e.target.value}))}
                        aria-label={"Cor da etiqueta "+editandoEtiqueta.nome}
                      />
                      <code>{String(editandoEtiqueta.cor).toUpperCase()}</code>
                    </div>
                  </div>
                  <div className="wa-tag-manager-actions">
                    <button type="button" className="button-secondary" onClick={()=>setEditandoEtiqueta(null)} data-ui-action="neutral">Cancelar</button>
                    <button type="button" className="primary" disabled={salvandoEtiqueta||!editandoEtiqueta.nome.trim()} onClick={salvarEdicaoEtiqueta} data-ui-action="neutral">Salvar</button>
                  </div>
                </>:<>
                  <div className="wa-tag-manager-info">
                    <span className="wa-tag-color-preview" style={{background:etiqueta.cor||"#64748B"}}/>
                    <div>
                      <strong>{etiqueta.nome}</strong>
                      <small>{Number(etiqueta.uso||0)} atendimento{Number(etiqueta.uso||0)===1?"":"s"}</small>
                    </div>
                  </div>
                  <div className="wa-tag-manager-actions">
                    <button type="button" className="button-secondary" onClick={()=>iniciarEdicaoEtiqueta(etiqueta)} data-ui-action="neutral">Editar</button>
                    <button type="button" className="button-secondary danger-link" onClick={()=>apagarEtiqueta(etiqueta)} data-ui-action="delete">Apagar</button>
                  </div>
                </>}
              </div>
            })}
            {!etiquetas.length?<div className="dashboard-empty">Nenhuma etiqueta cadastrada.</div>:null}
          </div>
        </div>
      </div>:null}

      {modalEvento?<div className="modal-backdrop" onMouseDown={()=>!salvandoEvento&&setModalEvento(false)}>
        <div className="modal" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:560}}>
          <div className="modal-head">
            <div>
              <h2>Criar evento</h2>
              <p className="muted">
                {selecionada?.cliente_nome||selecionada?.nome||"Cliente"}
                {selecionada?.processo_numero?" · #"+selecionada.processo_numero:""}
              </p>
            </div>
            <button type="button" disabled={salvandoEvento} onClick={()=>setModalEvento(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>
          <form onSubmit={salvarEventoConversa}>
            <div style={{padding:"0 14px 14px"}}>
              <div className="form-grid">
                <label>Tipo
                  <select value={eventoForm.tipo} onChange={e=>mudarTipoEvento(e.target.value)}>
                    <option value="CONTATO">Contato / Retorno</option>
                    <option value="ENTREGA">Entrega</option>
                    <option value="LEMBRETE">Lembrete</option>
                    <option value="OUTRO">Outro</option>
                  </select>
                </label>
                <label>Data e hora
                  <input
                    required
                    type="datetime-local"
                    value={eventoForm.data_inicio}
                    onChange={e=>setEventoForm({...eventoForm,data_inicio:e.target.value})}
                  />
                </label>
                <label className="span2">Título
                  <input required value={eventoForm.titulo} onChange={e=>setEventoForm({...eventoForm,titulo:e.target.value})}/>
                </label>
              </div>
              <label className="wa-command-field">O que precisa ser feito / enviado
                <textarea
                  rows={4}
                  value={eventoForm.descricao}
                  onChange={e=>setEventoForm({...eventoForm,descricao:e.target.value})}
                  placeholder="Ex.: chamar o cliente para confirmar retirada, enviar foto do material, combinar entrega..."
                />
              </label>
              {eventoForm.tipo==="ENTREGA"&&selecionada?.data_prevista_entrega?<small className="muted">
                A previsão atual do pedido é {new Date(String(selecionada.data_prevista_entrega)+"T12:00:00").toLocaleDateString("pt-BR")}.
              </small>:null}
            </div>
            <div className="modal-footer">
              <button type="button" className="button-secondary" disabled={salvandoEvento} onClick={()=>setModalEvento(false)} data-ui-action="neutral">Cancelar</button>
              <button type="submit" className="primary" disabled={salvandoEvento||!eventoForm.titulo.trim()||!eventoForm.data_inicio} data-ui-action="add">
                {salvandoEvento?"Criando...":"Criar evento"}
              </button>
            </div>
          </form>
        </div>
      </div>:null}

      {historicoMensagem?<div className="modal-backdrop" onMouseDown={()=>setHistoricoMensagem(null)}>
        <div className="modal wa-message-action-modal" role="dialog" aria-modal="true" aria-labelledby="wa-history-title" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head"><h2 id="wa-history-title">Histórico da mensagem</h2><button aria-label="Fechar histórico" onClick={()=>setHistoricoMensagem(null)} data-ui-icon="true" data-ui-action="neutral">✕</button></div>
          <div style={{maxHeight:'55vh',overflowY:'auto',padding:16}}>
            {historicoMensagem.loading?<p>Carregando...</p>:historicoMensagem.erro?<p role="alert">{historicoMensagem.erro}</p>:historicoMensagem.versoes?.map((v:any,i:number)=><div key={v.id} style={{borderBottom:'1px solid #ddd',padding:'12px 0'}}>
              <small>{i===0?'Original':'Alteração'} · {v.criado_em?new Date(v.criado_em).toLocaleString('pt-BR'):'Data não registrada'} · {v.autor||(v.origem==='WHATSAPP'?'WhatsApp Business':v.origem==='SISTEMA'?'Sistema':'Registro anterior')}</small>
              <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{v.texto}</p>
            </div>)}
            <p className="muted">Alterações feitas antes da ativação deste registro podem ter somente o texto original e a última versão disponível.</p>
          </div>
        </div>
      </div>:null}
      {modalPreservacao?<div className="modal-backdrop" onMouseDown={()=>setModalPreservacao(false)}>
        <div className="modal wa-message-action-modal" role="dialog" aria-modal="true" aria-labelledby="wa-preservation-title" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head"><h2 id="wa-preservation-title">Preservação das conversas</h2><button aria-label="Fechar preservação" onClick={()=>setModalPreservacao(false)} data-ui-icon="true" data-ui-action="neutral">✕</button></div>
          <div style={{padding:16}}>
            {preservacao?<>
              <p>{preservacao.historico.mensagens.toLocaleString('pt-BR')} mensagens registradas desde {preservacao.historico.primeira_mensagem?new Date(preservacao.historico.primeira_mensagem).toLocaleDateString('pt-BR'):'—'}.</p>
              <p>Anexos: {preservacao.midias.salvos} com cópia remota verificada; {preservacao.midias.locais} locais; {preservacao.midias.pendentes} aguardando verificação; {preservacao.midias.falhas} com falha na última tentativa.</p>
              <p className="muted">{preservacao.midias.verificacoes_disponiveis??0} anexos disponíveis para nova tentativa agora.
                {!preservacao.midias.verificacoes_disponiveis&&preservacao.midias.proxima_tentativa?' Próxima tentativa prevista: '+new Date(preservacao.midias.proxima_tentativa).toLocaleString('pt-BR',{timeZone:'America/Bahia'})+'.':''}</p>
              {preservacao.midias.falhas_sem_origem_vinculada>0?<p>{preservacao.midias.falhas_sem_origem_vinculada} falhas sem arquivo vinculado nem identificador original. Esses anexos exigem conferência do histórico original.</p>:null}
              {preservacao.falhas_por_causa?.length?<ul>{preservacao.falhas_por_causa.map((causa:{codigo:string;descricao:string;quantidade:number})=><li key={causa.codigo}>{causa.quantidade} — {causa.descricao}</li>)}</ul>:null}
              {resultadoPreservacao?<p role="status">{resultadoPreservacao}</p>:null}
              {preservacao.alertas.map((a:string)=><p key={a} role="status">⚠ {a}</p>)}
              <p className="muted">{preservacao.observacao}</p>
            </>:<p>Carregando diagnóstico...</p>}
          </div>
          <div className="modal-footer"><button className="button-secondary" onClick={()=>{void carregarPreservacao();}} data-ui-action="neutral">Atualizar</button><button className="primary" disabled={verificandoPreservacao} onClick={verificarAnexos} data-ui-action="neutral">{verificandoPreservacao?'Verificando...':'Verificar anexos'}</button></div>
        </div>
      </div>:null}

      {editandoMensagem?<div className="modal-backdrop" onMouseDown={()=>setEditandoMensagem(null)}>
        <div className="modal wa-message-action-modal" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head">
            <div><h2>Preparar correção</h2><p className="muted">A mensagem original permanece no WhatsApp. Prepare uma nova mensagem de correção e revise antes de enviar.</p></div>
            <button onClick={()=>setEditandoMensagem(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>
          <label className="wa-command-field">Mensagem
            <textarea rows={6} value={editandoMensagem.texto} onChange={e=>setEditandoMensagem({...editandoMensagem,texto:e.target.value})}/>
          </label>
          <div className="modal-footer">
            <button type="button" className="button-secondary" onClick={()=>setEditandoMensagem(null)} data-ui-action="neutral">Cancelar</button>
            <button type="button" className="primary" disabled={!String(editandoMensagem.texto||"").trim()} onClick={()=>{const correcao="Correção: "+String(editandoMensagem.texto).trim();setTexto(atual=>atual.trim()?atual+"\n\n"+correcao:correcao);setEditandoMensagem(null);}} data-ui-action="neutral">Preparar mensagem</button>
          </div>
        </div>
      </div>:null}

      {excluindoConversa?<div className="modal-backdrop" onMouseDown={()=>{if(!excluindoConversaAgora)setExcluindoConversa(null);}}>
        <div className="modal wa-message-action-modal" role="dialog" aria-modal="true" aria-labelledby="wa-delete-chat-title" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head">
            <h2 id="wa-delete-chat-title">Excluir conversa?</h2>
            <button disabled={excluindoConversaAgora} onClick={()=>setExcluindoConversa(null)} aria-label="Fechar confirmação" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>
          <p><strong>{nomeConversa(excluindoConversa)}</strong><br/>{formatPhone(excluindoConversa.wa_id)}</p>
          <p>A conversa será excluída do sistema e do WhatsApp conectado <strong>{formatPhone(excluindoConversa.conta)}</strong>. A exclusão no WhatsApp não pode ser desfeita. O cliente continuará com a cópia dele.</p>
          <p>Cadastro do cliente, orçamentos, pedidos, pagamentos e seus documentos serão preservados. A IA deste atendimento será desligada. Se o cliente enviar uma nova mensagem, a conversa poderá reaparecer.</p>
          {erroExclusaoConversa?<p role="alert" className="login-error">{erroExclusaoConversa}</p>:null}
          <div className="modal-footer">
            <button type="button" className="button-secondary" disabled={excluindoConversaAgora} onClick={()=>setExcluindoConversa(null)} data-ui-action="neutral">Cancelar</button>
            <button type="button" className="wa-danger-button" disabled={excluindoConversaAgora||Boolean(erroExclusaoConversa)} onClick={confirmarExclusaoConversa} data-ui-action="delete">{excluindoConversaAgora?"Excluindo...":"Excluir dos dois"}</button>
          </div>
        </div>
      </div>:null}

      {excluindoMensagem?<div className="modal-backdrop" onMouseDown={()=>setExcluindoMensagem(null)}>
        <div className="modal wa-message-action-modal" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head">
            <div><h2>Ocultar mensagem no sistema?</h2><p className="muted">A mensagem continuará visível para o cliente no WhatsApp. Esta ação apenas a oculta no histórico do sistema.</p></div>
            <button onClick={()=>setExcluindoMensagem(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>
          <div className="wa-message-delete-preview">{String(excluindoMensagem.texto||"").slice(0,260)}</div>
          <div className="modal-footer">
            <button type="button" className="button-secondary" onClick={()=>setExcluindoMensagem(null)} title={"Não, cancelar"} data-ui-action="neutral">Cancelar</button>
            <button type="button" className="wa-danger-button" disabled={salvandoMensagem} onClick={confirmarExclusaoMensagem} title={"Sim, ocultar no sistema"} data-ui-action="neutral">{salvandoMensagem?"Ocultando...":"Ocultar mensagem"}</button>
          </div>
        </div>
      </div>:null}

      {modalFotos?<div className="modal-backdrop" onMouseDown={()=>setModalFotos(false)}>
        <div className="modal wa-profile-modal" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head">
            <div>
              <h2>Conectar para Fotos</h2>
              <p className="muted">Essa conexão usa o What's App Web apenas para consultar as fotos de perfil dos contatos. As mensagens continuam pela integração oficial da Meta.</p>
            </div>
            <button onClick={()=>setModalFotos(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          {fotoExibida?<p className="muted" style={{marginBottom:8}}>Fotos disponíveis: imagens de contatos já carregadas no ERP.</p>:null}
          <p className="muted" style={{marginBottom:8}}>Conexão para consultar novas fotos:</p>
          <div className="wa-profile-status">
            <span className={perfilStatus?.ready?"badge ok":"badge partial"}>
              {perfilStatus===null
                ?"Verificando conexão..."
                :perfilStatus?.ready
                  ?"Conectado"
                  :perfilStatus?.restoring
                    ?"Sincronizando conexão..."
                    :perfilStatus?.state==="AGUARDANDO_PAREAMENTO"
                      ?"Aguardando pareamento"
                      :perfilStatus?.hasQr
                        ?"Aguardando leitura do QR"
                        :["CARREGANDO","INICIALIZANDO"].includes(perfilStatus?.state)
                          ?"Abrindo What's App Web..."
                          :"Não conectado"}
            </span>
            {perfilStatus?.error?<small>{perfilStatus.error}</small>:null}
          </div>

          {perfilStatus===null
            ?<div className="wa-profile-ready">
              <strong>Verificando a conexão salva...</strong>
              <p>O sistema está consultando a sessão do What's App Web usada somente para as fotos.</p>
            </div>
            :perfilStatus?.ready
            ?<div className="wa-profile-ready">
              <strong>What's App conectado para consulta de fotos.</strong>
              <p>As fotos que estiverem disponíveis pelas configurações de privacidade dos clientes aparecerão automaticamente na lista e no perfil do atendimento.</p>
            </div>
            :perfilStatus?.restoring
              ?<div className="wa-profile-ready">
                <strong>Sessão salva — sincronização em andamento.</strong>
                <p>A conexão está sendo verificada. Fotos já armazenadas podem aparecer enquanto novas consultas aguardam.</p>
                <p>O status atualiza automaticamente. Não é necessário limpar a sessão ou gerar outro QR Code.</p>
              </div>
              :<div className="wa-pairing-box">
                <div className="wa-profile-ready">
                  <strong>Conexão pelo QR oficial do What's App Web</strong>
                  <p>O navegador do servidor será vinculado como um aparelho conectado apenas para consultar as fotos dos contatos.</p>
                </div>

                <button type="button" className="primary" disabled={gerandoQr} onClick={gerarQrWhatsapp} data-ui-action="neutral">
                  {gerandoQr?"Abrindo What's App Web...":perfilStatus?.hasQr?"QR pronto":"Gerar QR Code"}
                </button>

                {perfilStatus?.hasQr
                  ?<div className="wa-pairing-code" style={{marginTop:18,width:"100%",display:"flex",flexDirection:"column",alignItems:"center",gap:12}}>
                    <span style={{fontWeight:700}}>Escaneie este QR Code com o celular da empresa</span>
                    <img
                      key={"qr-"+qrNonce}
                      src={"/api/whatsapp/perfil/qr?ts="+qrNonce}
                      alt="QR Code do What's App Web"
                      style={{width:420,maxWidth:"92%",height:"auto",imageRendering:"pixelated",background:"#fff",padding:20,borderRadius:16,border:"1px solid #d1d5db"}}
                    />
                    <button type="button" className="button-secondary" onClick={()=>setQrNonce(Date.now())} data-ui-action="neutral">Atualizar QR</button>
                    <small className="muted">O QR fica parado para facilitar a leitura. Atualize apenas se o What's App informar que ele expirou.</small>
                  </div>
                  :qrNonce>0
                    ?<div className="wa-pairing-code" style={{marginTop:16,width:"100%"}}>
                      <span>Tela real do What's App Web</span>
                      <img
                        key={qrNonce}
                        src={"/api/whatsapp/perfil/tela?ts="+qrNonce}
                        alt="Tela do What's App Web"
                        style={{width:"100%",maxWidth:700,height:"auto",objectFit:"contain",background:"#fff",padding:8,borderRadius:12,border:"1px solid #e5e7eb"}}
                        onError={e=>{e.currentTarget.style.opacity="0.25"}}
                        onLoad={e=>{e.currentTarget.style.opacity="1"}}
                      />
                      <small className="muted">Esta tela aparece apenas enquanto o What's App Web está carregando.</small>
                    </div>
                    :null}

                <div className="wa-profile-steps">
                  <strong>No celular da empresa:</strong>
                  <ol>
                    <li>Abra o What's App.</li>
                    <li>Entre em <b>Aparelhos conectados</b>.</li>
                    <li>Toque em <b>Conectar um aparelho</b>.</li>
                    <li>Escaneie o QR Code mostrado acima.</li>
                  </ol>
                </div>

                {perfilStatus?.savedSession
                  ?<button type="button" className="button-secondary" onClick={limparSessaoFotos} data-ui-action="neutral">Limpar sessão salva</button>
                  :null}
            </div>}
        </div>
      </div>:null}

      {visualizandoMidia?<div className="modal-backdrop" onMouseDown={()=>setVisualizandoMidia(null)}>
        <div className="modal" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:760}}>
          <div className="modal-head">
            <div>
              <h2>{visualizandoMidia.tipo==="IMAGE"?"Visualizar imagem":"Visualizar documento"}</h2>
              <p className="muted">Anexo recebido no WhatsApp</p>
            </div>
            <button type="button" onClick={()=>setVisualizandoMidia(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <div style={{padding:"0 14px 14px"}}>
            {visualizandoMidia.tipo==="IMAGE"?<div style={{display:"flex",justifyContent:"center",background:"#f8fafc",borderRadius:12,padding:10}}>
              <img
                src={"/api/whatsapp/midia/"+encodeURIComponent(visualizandoMidia.id)}
                alt={visualizandoMidia.nome_arquivo||"Imagem do WhatsApp"}
                style={{maxWidth:"100%",maxHeight:"68vh",objectFit:"contain",borderRadius:8}}
              />
            </div>:<div style={{padding:20,border:"1px solid #e5e7eb",borderRadius:12,background:"#f8fafc",textAlign:"center"}}>
              <div style={{fontSize:42,marginBottom:10}}>📄</div>
              <strong style={{display:"block",marginBottom:12}}>Documento recebido</strong>
              <a
                className="button-secondary"
                href={"/api/whatsapp/midia/"+encodeURIComponent(visualizandoMidia.id)}
                target="_blank"
                rel="noopener noreferrer"
               data-ui-action="neutral">Abrir documento</a>
            </div>}
          </div>

          <div className="modal-footer" style={{display:"flex",justifyContent:"space-between",gap:10}}>
            <a
              className="button-secondary"
              href={"/api/whatsapp/midia/"+encodeURIComponent(visualizandoMidia.id)}
              target="_blank"
              rel="noopener noreferrer"
             data-ui-action="neutral">Abrir em nova aba</a>
            <div style={{display:"flex",gap:10}}>
              <button type="button" className="button-secondary" onClick={()=>setVisualizandoMidia(null)} data-ui-action="neutral">Fechar</button>
              {visualizandoMidia.direcao==="ENTRADA"&&["IMAGE","DOCUMENT"].includes(visualizandoMidia.tipo)?<button
                type="button"
                className="primary"
                onClick={()=>abrirPagamentoMensagem(visualizandoMidia)}
               title={"Registrar como pagamento"} data-ui-action="neutral">Registrar pagamento</button>:null}
            </div>
          </div>
        </div>
      </div>:null}

      {pagamentoMensagem?<div className="modal-backdrop" onMouseDown={()=>!salvandoPagamento&&setPagamentoMensagem(null)}>
        <div className="modal" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:520}}>
          <div className="modal-head">
            <div>
              <h2>Registrar pagamento</h2>
              <p className="muted">
                {selecionada?.processo_numero
                  ?(selecionada.processo_fase==="ORCAMENTO"?"Orçamento #":"Venda #")+selecionada.processo_numero+" · "+(selecionada.cliente_nome||selecionada.nome||"Cliente")
                  :"Conversa sem processo vinculado"}
              </p>
            </div>
            <button type="button" disabled={salvandoPagamento} onClick={()=>setPagamentoMensagem(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <form onSubmit={registrarPagamentoMensagem}>
            <label>Data do pagamento<input required type="date" max={dataPagamentoHoje()} value={pagamentoForm.data_pagamento} onChange={e=>setPagamentoForm({...pagamentoForm,data_pagamento:e.target.value})}/></label>
            <div style={{padding:"0 14px 14px"}}>
              <div style={{marginBottom:14,padding:10,border:"1px solid #e5e7eb",borderRadius:10,background:"#f8fafc"}}>
                <strong style={{display:"block"}}>Comprovante recebido no WhatsApp</strong>
                <small className="muted">{pagamentoMensagem.nome_arquivo||pagamentoMensagem.tipo}</small>
              </div>

              <div className="form-grid">
                <label>Valor recebido
                  <input
                    autoFocus
                    required
                    inputMode="numeric"
                    placeholder="R$ 0,00"
                    value={pagamentoForm.valor}
                    onChange={e=>setPagamentoForm({...pagamentoForm,valor:formatarMoedaInput(e.target.value)})}
                  />
                </label>
                <label>Forma
                  <select value={pagamentoForm.forma} onChange={e=>setPagamentoForm({...pagamentoForm,forma:e.target.value})}>
                    <option value="PIX">PIX</option>
                    <option value="CARTAO">Cartão</option>
                  </select>
                </label>
              </div>

              <label className="payment-check">
                <input type="checkbox" checked={pagamentoForm.reposicao} onChange={e=>setPagamentoForm({...pagamentoForm,reposicao:e.target.checked})}/>
                <span>Este pedido é reposição</span>
              </label>
              <label className="payment-check">
                <input type="checkbox" checked={recebimentoConferido} onChange={e=>setRecebimentoConferido(e.target.checked)} style={{marginTop:3}} />
                Confirmo que conferi o recebimento efetivo deste valor. O anexo sozinho não comprova pagamento.
              </label>
              {pagamentoForm.forma==="CARTAO"?<label style={{display:"block",marginTop:12}}>Parcelas do cartão
                <select value={pagamentoForm.parcelas} onChange={e=>setPagamentoForm({...pagamentoForm,parcelas:e.target.value})}>
                  <option value="1">1x sem juros</option>
                  <option value="2">2x sem juros</option>
                  <option value="3">3x sem juros</option>
                </select>
              </label>:null}
              {selecionada?.processo_fase==="ORCAMENTO"?<div style={{marginTop:12,padding:10,border:"1px solid #fde68a",borderRadius:10,background:"#fffbeb",fontSize:13}}>
                Ao registrar este pagamento, o orçamento será convertido automaticamente em venda.
              </div>:null}
              {selecionada?.valor_total!=null?<div className="muted" style={{marginTop:12,fontSize:13}}>
                Total do processo: R$ {Number(selecionada.valor_total||0).toLocaleString("pt-BR",{minimumFractionDigits:2})}
                {" · "}Já pago: R$ {Number(selecionada.valor_pago||0).toLocaleString("pt-BR",{minimumFractionDigits:2})}
                {" · "}Saldo: R$ {Math.max(0,Number(selecionada.valor_total||0)-Number(selecionada.valor_pago||0)).toLocaleString("pt-BR",{minimumFractionDigits:2})}
              </div>:null}
            </div>

            <div className="modal-footer">
              <button type="button" className="button-secondary" disabled={salvandoPagamento} onClick={()=>setPagamentoMensagem(null)} data-ui-action="neutral">Cancelar</button>
              <button type="submit" className="primary" disabled={salvandoPagamento||!pagamentoForm.valor||!recebimentoConferido} data-ui-action="neutral">
                {salvandoPagamento?"Registrando...":"Registrar pagamento"}
              </button>
            </div>
          </form>
        </div>
      </div>:null}

      {modalCatalogo?<div className="modal-backdrop" onMouseDown={()=>setModalCatalogo(false)}>
        <div className="modal large" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:1100}}>
          <div className="modal-head">
            <div>
              <h2>Biblioteca de Catálogo</h2>
              <p className="muted">Fotos e vídeos aprovados para apresentação dos produtos no WhatsApp.</p>
            </div>
            <button onClick={()=>setModalCatalogo(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <form onSubmit={adicionarMidiaCatalogo} style={{padding:"14px",border:"1px solid #e5e7eb",borderRadius:12,marginBottom:18}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,marginBottom:12}}>
              <h3 style={{margin:0}}>Adicionar mídia</h3>
              <button className="primary" type="submit" disabled={catalogoSalvando||!catalogoForm.arquivo} title={"Adicionar ao catálogo"} data-ui-action="add">
                {catalogoSalvando?"Enviando...":"Adicionar mídia"}
              </button>
            </div>
            <div className="form-grid">
              <label>Categoria
                <select value={catalogoForm.categoria} onChange={e=>setCatalogoForm({...catalogoForm,categoria:e.target.value})}>
                  {CATALOGO_CATEGORIAS.map(([id,nome])=><option key={id} value={id}>{nome}</option>)}
                </select>
              </label>
              <label>Ordem
                <input type="number" min="0" value={catalogoForm.ordem} onChange={e=>setCatalogoForm({...catalogoForm,ordem:e.target.value})}/>
              </label>
              <label className="span2">Foto ou vídeo
                <input required type="file" accept=".jpg,.jpeg,.png,.webp,.mp4,image/jpeg,image/png,image/webp,video/mp4" onChange={e=>setCatalogoForm({...catalogoForm,arquivo:e.target.files?.[0]??null})}/>
              </label>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginTop:10}}>
              <label style={{display:"flex",flexDirection:"column",gap:6}}>
                <span>Título para identificar</span>
                <input
                  value={catalogoForm.titulo}
                  onChange={e=>setCatalogoForm({...catalogoForm,titulo:e.target.value})}
                  placeholder="Ex.: Tabela Adulto, Short Masculino..."
                  style={{width:"100%"}}
                />
              </label>
              <label style={{display:"flex",flexDirection:"column",gap:6}}>
                <span>Legenda opcional</span>
                <input
                  value={catalogoForm.legenda}
                  onChange={e=>setCatalogoForm({...catalogoForm,legenda:e.target.value})}
                  placeholder="Ex.: Colete dupla face personalizado"
                  style={{width:"100%"}}
                />
              </label>
            </div>
          </form>

          <div style={{display:"flex",gap:6,alignItems:"center",marginBottom:10,flexWrap:"wrap"}}>
            {CATALOGO_CATEGORIAS.map(([id,nome])=><button
              key={id}
              type="button"
              className={catalogoFiltro===id?"primary":"button-secondary"}
              style={{padding:"5px 9px",fontSize:11,minHeight:28}}
              onClick={()=>setCatalogoFiltro(id)}
             data-ui-action="neutral">{nome}</button>)}
            <div style={{marginLeft:"auto",display:"flex",gap:6,alignItems:"center"}}>
              {catalogoFiltro?<button
                type="button"
                className="primary"
                style={{padding:"5px 10px",fontSize:11,minHeight:28}}
                disabled={!selecionada?.id||catalogoEnviando!==null}
                onClick={enviarCategoriaCatalogoChat}
                title={selecionada?.id?"Enviar todas as mídias On desta categoria":"Selecione uma conversa"}
               data-ui-action="neutral">
                {catalogoEnviando==="categoria:"+catalogoFiltro?"Enviando...":"Enviar categoria"}
              </button>:null}
            </div>
          </div>

          {!selecionada?.id?<div className="muted" style={{fontSize:12,marginBottom:8}}>Selecione uma conversa para habilitar os botões de envio do catálogo.</div>:null}

          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))",gap:10,maxHeight:"55vh",overflow:"auto",paddingRight:4}}>
            {catalogoMidias.filter(m=>!catalogoFiltro||m.categoria===catalogoFiltro).map(m=><div key={m.id} style={{border:"1px solid #e5e7eb",borderRadius:12,overflow:"hidden",background:"#fff"}}>
              <div style={{height:105,background:"#f8fafc",display:"flex",alignItems:"center",justifyContent:"center",overflow:"hidden"}}>
                {m.tipo==="VIDEO"
                  ?<video
                      src={"/api/whatsapp/catalogo/"+m.id+"/arquivo"}
                      preload="metadata"
                      muted
                      onClick={()=>setCatalogoPreview(m)}
                      style={{width:"100%",height:"100%",objectFit:"cover",cursor:"pointer"}}
                    />
                  :<img
                      src={"/api/whatsapp/catalogo/"+m.id+"/arquivo"}
                      alt={m.titulo||m.legenda||m.nome_arquivo}
                      onClick={()=>setCatalogoPreview(m)}
                      style={{width:"100%",height:"100%",objectFit:"cover",cursor:"pointer"}}
                    />}
              </div>
              <div style={{padding:9}}>
                <strong style={{display:"block",marginBottom:2}}>{m.titulo||"Sem título"}</strong>
                <small className="muted" style={{display:"block",marginBottom:4}}>{rotuloCategoriaCatalogo(m.categoria)}</small>
                <small className="muted" style={{display:"block",wordBreak:"break-word"}}>{m.nome_arquivo}</small>
                {m.legenda?<p style={{margin:"5px 0",fontSize:12}}>{m.legenda}</p>:null}
                <div style={{display:"flex",gap:6,alignItems:"center",marginTop:8,flexWrap:"nowrap"}}>
                  <label style={{display:"flex",alignItems:"center",gap:4,fontSize:11,marginRight:2}}>
                    Ord.
                    <input
                      type="number"
                      min="0"
                      defaultValue={m.ordem}
                      style={{width:42,height:28,padding:"2px 4px",fontSize:11}}
                      onBlur={e=>{
                        const ordem=Number(e.currentTarget.value||0);
                        if(ordem!==Number(m.ordem||0))atualizarMidiaCatalogo(m,{ordem});
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    disabled={!selecionada?.id||catalogoEnviando!==null}
                    onClick={()=>enviarMidiaCatalogoChat(m)}
                    title={selecionada?.id?"Enviar este arquivo":"Selecione uma conversa"}
                    aria-label="Enviar"
                    style={{
                      width:30,height:30,padding:0,border:"1px solid #e5e7eb",borderRadius:7,
                      background:"#fff",display:"inline-flex",alignItems:"center",justifyContent:"center"
                    }}
                   data-ui-icon="true" data-ui-action="neutral">
                    <span aria-hidden="true" style={{color:"#D97706",fontSize:16,lineHeight:1}}>➤</span>
                  </button>

                  <button
                    type="button"
                    onClick={()=>atualizarMidiaCatalogo(m,{ativo:!m.ativo})}
                    title={m.ativo?"Desativar":"Ativar"}
                    aria-label={m.ativo?"On":"Off"}
                    style={{
                      width:30,height:30,padding:0,border:"1px solid #e5e7eb",borderRadius:7,
                      background:"#fff",display:"inline-flex",alignItems:"center",justifyContent:"center"
                    }}
                   data-ui-action="neutral">
                    <span aria-hidden="true" style={{color:m.ativo?"#16A34A":"#9CA3AF",fontSize:14,fontWeight:800,lineHeight:1}}>
                      {m.ativo?"●":"○"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={()=>abrirEdicaoCatalogo(m)}
                    title="Editar legenda"
                    aria-label="Editar"
                    style={{
                      width:30,height:30,padding:0,border:"1px solid #e5e7eb",borderRadius:7,
                      background:"#fff",display:"inline-flex",alignItems:"center",justifyContent:"center"
                    }}
                   data-ui-icon="true" data-ui-action="neutral">
                    <span aria-hidden="true" style={{color:"#0284C7",fontSize:15,lineHeight:1}}>📝</span>
                  </button>

                  <button
                    type="button"
                    onClick={()=>excluirMidiaCatalogo(m)}
                    title="Excluir"
                    aria-label="Excluir"
                    style={{
                      width:30,height:30,padding:0,border:"1px solid #e5e7eb",borderRadius:7,
                      background:"#fff",display:"inline-flex",alignItems:"center",justifyContent:"center"
                    }}
                   data-ui-icon="true" data-ui-action="delete">
                    <span aria-hidden="true" style={{color:"#DC2626",fontSize:15,lineHeight:1}}>🗑</span>
                  </button>
                </div>
              </div>
            </div>)}
            {!catalogoMidias.filter(m=>!catalogoFiltro||m.categoria===catalogoFiltro).length
              ?<div className="dashboard-empty">Nenhuma mídia cadastrada nesta categoria.</div>
              :null}
          </div>
        </div>
      </div>:null}

      {catalogoPreview?<div className="modal-backdrop" style={{zIndex:1190}} onMouseDown={()=>setCatalogoPreview(null)}>
        <div className="modal" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:900}}>
          <div className="modal-head">
            <div>
              <h2>{catalogoPreview.titulo||"Visualizar mídia"}</h2>
              <p className="muted">{rotuloCategoriaCatalogo(catalogoPreview.categoria)}</p>
            </div>
            <button type="button" onClick={()=>setCatalogoPreview(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>
          <div style={{padding:"0 14px 14px",display:"flex",justifyContent:"center",background:"#f8fafc"}}>
            {catalogoPreview.tipo==="VIDEO"
              ?<video
                  src={"/api/whatsapp/catalogo/"+catalogoPreview.id+"/arquivo"}
                  controls
                  autoPlay
                  style={{maxWidth:"100%",maxHeight:"72vh",borderRadius:10}}
                />
              :<img
                  src={"/api/whatsapp/catalogo/"+catalogoPreview.id+"/arquivo"}
                  alt={catalogoPreview.titulo||catalogoPreview.nome_arquivo}
                  style={{maxWidth:"100%",maxHeight:"72vh",objectFit:"contain",borderRadius:10}}
                />}
          </div>
          {catalogoPreview.legenda?<div style={{padding:"0 14px 14px"}}>
            <p style={{margin:0,whiteSpace:"pre-wrap"}}>{catalogoPreview.legenda}</p>
          </div>:null}
        </div>
      </div>:null}

      {catalogoEditando?<div className="modal-backdrop" style={{zIndex:1200}} onMouseDown={()=>!catalogoSalvando&&setCatalogoEditando(null)}>
        <div className="modal" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:520}}>
          <div className="modal-head">
            <div>
              <h2>Editar mídia do catálogo</h2>
              <p className="muted">{rotuloCategoriaCatalogo(catalogoEditando.categoria)} · {catalogoEditando.nome_arquivo}</p>
            </div>
            <button type="button" disabled={catalogoSalvando} onClick={()=>setCatalogoEditando(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <form onSubmit={salvarLegendaCatalogo}>
            <div style={{padding:"0 14px 14px"}}>
              <label className="wa-command-field">Título
                <input
                  autoFocus
                  value={catalogoTituloEdit}
                  onChange={e=>setCatalogoTituloEdit(e.target.value)}
                  placeholder="Ex.: Tabela Adulto"
                />
              </label>
              <label className="wa-command-field">Legenda
                <textarea
                  autoFocus
                  rows={5}
                  value={catalogoLegendaEdit}
                  onChange={e=>setCatalogoLegendaEdit(e.target.value)}
                  placeholder="Digite a legenda desta mídia"
                />
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="button-secondary" disabled={catalogoSalvando} onClick={()=>setCatalogoEditando(null)} data-ui-action="neutral">Cancelar</button>
              <button type="submit" className="primary" disabled={catalogoSalvando} data-ui-action="neutral">
                {catalogoSalvando?"Salvando...":"Salvar legenda"}
              </button>
            </div>
          </form>
        </div>
      </div>:null}

      {confirmarEnvioComando?<div className="modal-backdrop wa-command-confirm-backdrop" onMouseDown={()=>!enviandoComando&&setConfirmarEnvioComando(false)}>
        <div className="modal" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:520}}>
          <div className="modal-head">
            <div>
              <h2>Confirmar envio</h2>
              <p className="muted">Confirme o comando e a conversa antes de enviar.</p>
            </div>
            <button type="button" disabled={enviandoComando} onClick={()=>setConfirmarEnvioComando(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <div style={{padding:"0 14px 14px"}}>
            <div style={{padding:12,border:"1px solid #e5e7eb",borderRadius:10,background:"#f8fafc",marginBottom:12}}>
              <small className="muted" style={{display:"block",marginBottom:4}}>Conversa</small>
              <strong>{selecionada?nomeConversa(selecionada):"-"}</strong>
            </div>
            <div style={{padding:12,border:"1px solid #e5e7eb",borderRadius:10,background:"#f8fafc"}}>
              <small className="muted" style={{display:"block",marginBottom:4}}>Comando</small>
              <strong>{formComando.comando}</strong>
              <div style={{marginTop:6,fontSize:13,whiteSpace:"pre-wrap"}}>
                {formComando.texto?.trim()||(
                  formComando.arquivo_nome
                    ?"Este comando enviará somente o anexo cadastrado."
                    :"Sem texto cadastrado."
                )}
              </div>
              {formComando.arquivo_nome?<small className="muted" style={{display:"block",marginTop:8}}>📎 {formComando.arquivo_nome}</small>:null}
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="button-secondary" disabled={enviandoComando} onClick={()=>setConfirmarEnvioComando(false)} data-ui-action="neutral">Cancelar</button>
            <button type="button" className="primary" disabled={enviandoComando} onClick={confirmarEnvioComandoAtual} data-ui-action="neutral">
              {enviandoComando?"Enviando...":"Confirmar envio"}
            </button>
          </div>
        </div>
      </div>:null}

      {modalAutomacao?<div className="modal-backdrop" onMouseDown={()=>setModalAutomacao(false)}>
        <div className="modal" onMouseDown={e=>e.stopPropagation()} style={{width:"min(680px,100%)"}}>
          <div className="modal-head">
            <div>
              <h2>Automação do WhatsApp</h2>
              <p className="muted">Piloto supervisionado: Chave Geral, IA dinâmica e Fluxo da IA apenas autorizam o funcionamento. Cada conversa precisa estar com IA ligada individualmente.</p>
            </div>
            <button onClick={()=>setModalAutomacao(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <div style={{display:"grid",gap:12}}>
            <div style={{display:"flex",justifyContent:"space-between",gap:16,padding:14,border:"1px solid #e5e7eb",borderRadius:10}}>
              <div><strong>Chave Geral</strong><p className="muted" style={{fontSize:12}}>Interrompe ou libera as funções automáticas autorizadas.</p></div>
              <button type="button" disabled={salvandoAutomacao} className={config?.automacao_ativa?"primary":"button-secondary"} onClick={()=>atualizarControleAutomacao("automacao_ativa",config?.automacao_ativa!==true)} data-ui-action="neutral">{config?.automacao_ativa?"Ligada":"Desligada"}</button>
            </div>
            <div style={{display:"flex",justifyContent:"space-between",gap:16,padding:14,border:"1px solid #e5e7eb",borderRadius:10}}>
              <div><strong>Atendimento por IA</strong><p className="muted" style={{fontSize:12}}>Controla juntos a IA dinâmica e o fluxograma. Respostas automáticas antigas continuam desligadas.</p></div>
              <button type="button" disabled={salvandoAutomacao||config?.automacao_ativa!==true} className={config?.ia_24h&&config?.fluxo_ia_ativo?"primary":"button-secondary"} onClick={()=>atualizarAtendimentoIa(!(config?.ia_24h&&config?.fluxo_ia_ativo))} data-ui-action="neutral">{config?.ia_24h&&config?.fluxo_ia_ativo?"Ligado":"Desligado"}</button>
            </div>
            <div style={{padding:14,border:"1px solid #e5e7eb",borderRadius:10}}>
              <strong>Início de novas conversas</strong>
              <p style={{margin:"8px 0 4px"}}>● Supervisionado — IA desligada por padrão</p>
              <p className="muted" style={{fontSize:12}}>Você liga a IA individualmente em cada cliente. O modo autônomo ficará disponível somente após a homologação integral do fluxograma.</p>
            </div>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,padding:14,border:"1px solid #e5e7eb",borderRadius:10}}>
              <div><strong>Fluxo da IA</strong><p className="muted" style={{fontSize:12}}>Abra o editor do fluxograma publicado.</p></div>
              <a className="button-secondary" style={{boxSizing:"border-box",width:104,height:36,padding:"0 12px",display:"inline-flex",justifyContent:"center",alignItems:"center",textDecoration:"none",borderRadius:999,border:"1px solid #d9dfe7",background:"#fff",color:"#263238",fontSize:13,fontWeight:500,flexShrink:0}} href="/whatsapp/fluxo" data-ui-action="neutral">Editar</a>
            </div>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,padding:14,border:"1px solid #e5e7eb",borderRadius:10}}>
              <div><strong>Conectar Fotos</strong><p className="muted" style={{fontSize:12}}>Gerencie a conexão para consultar fotos dos contatos.</p></div>
              <button type="button" className="button-secondary" style={{boxSizing:"border-box",width:104,height:36,padding:"0 12px",display:"inline-flex",justifyContent:"center",alignItems:"center",textDecoration:"none",borderRadius:999,border:"1px solid #d9dfe7",background:"#fff",color:"#263238",fontSize:13,fontWeight:500,flexShrink:0}} onClick={()=>{setModalAutomacao(false);abrirConexaoFotos();}} data-ui-action="neutral">Editar</button>
            </div>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,padding:14,border:"1px solid #e5e7eb",borderRadius:10}}>
              <div><strong>Aprendizado da IA</strong><p className="muted" style={{fontSize:12}}>Abra a área de validação de aprendizados e gatilhos.</p></div>
              <a className="button-secondary" style={{boxSizing:"border-box",width:104,height:36,padding:"0 12px",display:"inline-flex",justifyContent:"center",alignItems:"center",textDecoration:"none",borderRadius:999,border:"1px solid #d9dfe7",background:"#fff",color:"#263238",fontSize:13,fontWeight:500,flexShrink:0}} href="/whatsapp/aprendizado" data-ui-action="neutral">Editar</a>
            </div>
            <p className="muted" style={{fontSize:12}}>Mensagens automáticas antigas e follow-ups permanecem fora do piloto para evitar respostas duplicadas.</p>
          </div>

          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,padding:14,marginTop:12,border:"1px solid #e5e7eb",borderRadius:10}}>
            <div><strong>IA de todas as conversas existentes</strong><p className="muted" style={{fontSize:12}}>{estadoIaColetiva?"IA ligada em "+estadoIaColetiva.ligadas+" de "+estadoIaColetiva.total+" conversas.":"Consultando estado das conversas..."} Novos contatos continuam com IA desligada por padrão.</p></div>
            <button type="button" disabled={!estadoIaColetiva||salvandoIaColetiva} className={estadoIaColetiva?.todasLigadas?"primary":"button-secondary"} onClick={alternarIaTodasConversas} style={{minWidth:104,borderRadius:999}} data-ui-action="neutral">{estadoIaColetiva?.todasLigadas?"Ligado":"Desligado"}</button>
          </div>

          <div style={{marginTop:14,padding:"10px 12px",borderRadius:9,background:"#fff8e6",border:"1px solid #fde1a7",fontSize:12,color:"#7a5a14"}}>
            Modo supervisionado: deixe a IA desligada nas conversas até autorizar cada cliente. O botão coletivo também permite ligar todas, mas exige confirmação e não altera o padrão das novas conversas. Nenhum dado será apagado.
          </div>
        </div>
      </div>:null}

      {modalComandos?<div className="modal-backdrop" onMouseDown={()=>setModalComandos(false)}>
        <div className="modal large wa-command-modal" onMouseDown={e=>e.stopPropagation()}>
          <div className="modal-head">
            <div><h2>Comandos</h2><p className="muted">Revise e edite as mensagens fixas enviadas pelo sistema. As respostas inteligentes da IA ficam separadas dos comandos.</p></div>
            <button onClick={()=>setModalComandos(false)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
          </div>

          <div className="wa-command-layout">
            <div className="wa-command-list">
              <div className="wa-command-list-head"><strong>Mensagens fixas</strong><button className="button-secondary" onClick={novoComando} data-ui-action="add">+ Novo Comando</button></div>
              {comandos.map(c=><button key={c.id} className={"wa-command-item "+(editandoComando?.id===c.id?"active":"")} onClick={()=>editarComando(c)}>
                <div><strong>{c.comando||"-"}</strong><span>{c.nome}</span></div>
                <small>{c.automatico?"Automático":"Manual"} · {c.ativo?"Ativo":"Inativo"}{c.arquivo_nome?" · 📎 Anexo":""}</small>
              </button>)}
              {!comandos.length?<div className="dashboard-empty">Nenhum comando cadastrado.</div>:null}
            </div>

            <form className="wa-command-form" onSubmit={salvarComando}>
              <h3>{editandoComando?"Editar Comando":"Novo Comando"}</h3>
              <div className="form-grid">
                <label>Comando
                  <input required value={formComando.comando} onChange={e=>setFormComando({...formComando,comando:e.target.value})} placeholder="/pix"/>
                </label>
                <label className="span2">Nome
                  <input required value={formComando.nome} onChange={e=>setFormComando({...formComando,nome:e.target.value})}/>
                </label>
              </div>
              <label className="wa-command-field">Gatilhos automáticos <span>Um por linha. Use aspas para frase exata. Ex.: "Gostaria de conhecer o catálogo de produtos."</span>
                <textarea rows={4} value={formComando.gatilhos} onChange={e=>setFormComando({...formComando,gatilhos:e.target.value})}/>
              </label>
              <label className="wa-command-field">Texto da resposta <span>Opcional quando houver imagem ou documento</span>
                <textarea rows={8} value={formComando.texto} onChange={e=>setFormComando({...formComando,texto:e.target.value})}/>
              </label>
              <label className="wa-command-field">Imagem ou documento <span>Opcional · JPG, PNG, WEBP, PDF, DOC, DOCX, XLS ou XLSX · até 20 MB</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx,image/jpeg,image/png,image/webp,application/pdf"
                  onChange={e=>setFormComando({...formComando,arquivo:e.target.files?.[0]??null})}
                />
              </label>
              {formComando.arquivo?<div style={{padding:"8px 10px",border:"1px solid #e5e7eb",borderRadius:10,marginBottom:10}}>
                <strong>Arquivo selecionado:</strong> {formComando.arquivo.name}
              </div>:formComando.arquivo_nome?<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,padding:"8px 10px",border:"1px solid #e5e7eb",borderRadius:10,marginBottom:10}}>
                <span><strong>Anexo atual:</strong> {formComando.arquivo_nome}</span>
                <button type="button" className="button-secondary danger-link" onClick={removerAnexoComando} data-ui-action="delete">Remover anexo</button>
              </div>:null}
              <div className="checks">
                <label><input type="checkbox" checked={formComando.automatico} onChange={e=>setFormComando({...formComando,automatico:e.target.checked})}/> Envio Automático</label>
                <label><input type="checkbox" checked={formComando.ativo} onChange={e=>setFormComando({...formComando,ativo:e.target.checked})}/> Ativo</label>
              </div>
              <div className="modal-footer" style={{display:"flex",justifyContent:"flex-end",alignItems:"center",gap:8}}>
                {editandoComando?<button
                  className="button-secondary danger-link"
                  type="button"
                  onClick={excluirComando}
                  style={{minWidth:110,height:36}}
                 data-ui-action="delete">Excluir</button>:null}

                <button
                  className="button-secondary"
                  type="button"
                  disabled={!selecionada?.id||!editandoComando}
                  onClick={abrirConfirmacaoEnvioComando}
                  title={!selecionada?.id?"Selecione uma conversa":!editandoComando?"Selecione um comando":"Enviar este comando para a conversa selecionada"}
                  style={{minWidth:90,height:30}}
                 data-ui-action="neutral">Enviar</button>

                <button
                  className="primary"
                  type="submit"
                  style={{minWidth:110,height:36}}
                 data-ui-action="neutral">Salvar</button>
              </div>
            </form>
          </div>
        </div>
      </div>:null}
      <style jsx global>{`
        .wa-thread-main .wa-thread-orders{display:block;font-size:11px;color:var(--tone-555b6b,#555b6b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:2px 0}

        .wa-paste-preview{display:flex;flex-shrink:0;align-items:center;gap:12px;padding:10px 12px;background:var(--tone-f8fafc,#f8fafc);border-top:1px solid var(--tone-cbd5e1,#cbd5e1)}
        .wa-paste-preview img{display:block;width:100px;height:76px;object-fit:contain;border:1px solid var(--tone-cbd5e1,#cbd5e1);border-radius:8px;background:var(--tone-ffffff,#fff)}
        .wa-paste-preview>div{flex:1;min-width:0}
        .wa-paste-preview strong{display:block;font-size:12px}
        .wa-paste-preview span{display:block;margin-top:4px;font-size:11px;color:var(--tone-64748b,#64748b)}
        .wa-paste-preview>button{flex:0 0 auto}
        .wa-paste-error{padding:8px 12px;font-size:12px;color:var(--tone-b91c1c,#b91c1c);background:var(--tone-fef2f2,#fef2f2)}

        .wa-orders-modal{width:min(880px,calc(100vw - 32px));max-width:880px;padding:0;overflow:hidden}
        .wa-orders-modal .modal-head{padding:20px 22px;margin:0;border-bottom:1px solid #e2e8f0;align-items:flex-start}
        .wa-orders-modal .modal-head h2{margin:0;font-size:18px}
        .wa-orders-modal .modal-head p{margin:6px 0 0;font-size:13px}
        .wa-orders-scroll{max-height:55vh;overflow:auto}
        .wa-orders-table{width:100%;min-width:690px;border-collapse:collapse;table-layout:fixed;font-size:13px}
        .wa-orders-table th{background:#f8fafc;color:#64748b;font-size:11px;text-transform:uppercase;letter-spacing:.03em;text-align:left;padding:13px 16px;border-bottom:1px solid #e2e8f0}
        .wa-orders-table td{padding:16px;vertical-align:middle;border-bottom:1px solid #e2e8f0;line-height:1.45}
        .wa-orders-table th:nth-child(1){width:17%}.wa-orders-table th:nth-child(2){width:12%}.wa-orders-table th:nth-child(3){width:25%}.wa-orders-table th:nth-child(4){width:23%}.wa-orders-table th:nth-child(5){width:23%}
        .wa-order-team{overflow-wrap:anywhere}
        .wa-order-current{background:#f0f7ff}
        .wa-order-number{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
        .wa-order-current-badge{display:inline-block;border-radius:4px;padding:2px 6px;background:#dbeafe;color:#1d4ed8;font-size:10px}
        .wa-order-status{display:inline-block;max-width:100%;border:1px solid #cbd5e1;border-radius:6px;padding:4px 7px;font-size:11px;line-height:1.4}
        .wa-order-actions{display:flex;gap:6px;flex-wrap:wrap}
        .wa-orders-modal .wa-order-actions .wa-order-action{
          display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;
          height:32px!important;min-height:32px;min-width:72px;margin:0;padding:0 12px!important;
          border:1px solid var(--tone-cbd5e1,#cbd5e1);border-radius:999px;
          background:var(--tone-ffffff,#fff);color:var(--tone-334155,#334155);
          font-family:inherit;font-size:12px!important;font-weight:600;line-height:1;
          text-decoration:none;white-space:nowrap;box-shadow:none;cursor:pointer;
          transition:background .15s,border-color .15s;
        }
        .wa-orders-modal .wa-order-actions .wa-order-action:hover:not(:disabled){
          background:var(--tone-f1f5f9,#f1f5f9);border-color:var(--tone-94a3b8,#94a3b8);
        }
        .wa-orders-modal .wa-order-actions .wa-order-action:focus-visible{
          outline:2px solid #2563eb;outline-offset:2px;
        }
        .wa-orders-modal .wa-order-actions .wa-order-action:disabled{opacity:.55;cursor:not-allowed}
        .wa-orders-modal .modal-footer{margin:0;padding:16px 22px;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:10px}
        .wa-orders-modal .modal-footer button{min-height:36px}
        .wa-orders-error{margin:14px 22px}
        html[data-theme="dark"] .wa-orders-table th{background:#1c2a36;color:#a3b4c3}
        html[data-theme="dark"] .wa-orders-modal :is(.modal-head,.modal-footer),html[data-theme="dark"] .wa-orders-table :is(th,td){border-color:#344654}
        html[data-theme="dark"] .wa-order-current{background:#20394a}
        html[data-theme="dark"] .wa-order-current-badge{background:#244c70;color:#bfdbfe}
        html[data-theme="dark"] .wa-order-status{border-color:#526879}

        .whatsapp-page .wa-msg{position:relative}
        .wa-message-menu{position:absolute;top:3px;right:3px;z-index:2}
        .wa-message-menu:has(.wa-message-menu-options){z-index:20}
        .wa-message-menu-toggle{display:flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:0;border-radius:5px;background:transparent;color:inherit;font-size:23px;line-height:1;cursor:pointer;opacity:0}
        .wa-msg:hover .wa-message-menu-toggle,.wa-msg:focus-within .wa-message-menu-toggle,.wa-message-menu-toggle[aria-expanded="true"]{opacity:1}
        .wa-message-menu-toggle:hover{background:rgba(127,127,127,.18)}
        .wa-message-menu-options{position:absolute;right:0;top:28px;min-width:140px;padding:5px;background:var(--surface,#fff);color:var(--text,#18212b);border:1px solid rgba(127,127,127,.3);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.22)}
        .wa-message-menu-options button{display:block;width:100%;text-align:left;border:0;background:transparent;color:inherit;padding:9px 12px;border-radius:5px;font-size:13px;white-space:nowrap;cursor:pointer}
        .wa-message-menu-options button:hover,.wa-message-menu-options button:focus-visible{background:rgba(127,127,127,.16)}
        .wa-message-menu-options .wa-message-menu-delete{color:#dc2626}
        html[data-theme="dark"] .wa-message-menu-options{background:#202e39;color:#e7edf3;border-color:#3b5263}
        html[data-theme="dark"] .wa-message-menu-options .wa-message-menu-delete{color:#f87171}
        @media(hover:none),(pointer:coarse),(max-width:767px){.wa-message-menu-toggle{opacity:1;width:30px;height:30px}.wa-message-menu-options{top:32px}}
      `}</style>
    </main>
  </AppShell>
}



