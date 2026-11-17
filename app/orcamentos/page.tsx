"use client";
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";
import {dataPagamentoHoje} from "@/lib/payment-date";
import {FORMAS_PAGAMENTO} from "@/lib/payment-methods";
import {statusOrcamentoNormalizado} from "@/lib/quote-status-sync";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ResumoComercial from "@/components/ui/ResumoComercial";
import ActionsMenu from "@/components/ui/ActionsMenu";
import {calcularDescontoOrcamento,descontoParaEdicao} from "@/lib/quote-discount";

type Orcamento = {
  id:string; numero:number; quantidade_pecas:string|number; data_criacao:string; prazo_dias_uteis:number|null; status:string|null;
  valor_total:string|number; desconto_total:string|number; equipe_empresa:string|null;
  cliente_nome:string|null; cliente_whatsapp:string|null; cliente_cpf_cnpj:string|null; vendedor_id:string|null; vendedor_nome:string|null;
};
type Cliente = { id:string; nome:string; equipe_empresa:string|null; cpf_cnpj:string|null };
type Vendedor = { id:string; nome:string };
type Produto = { id:string; codigo:string; nome:string; preco:string|number|null; tecido:string|null; tamanho:string|null; manga:string|null; publico:string|null };
type ItemForm = { produto_id:string; produto_busca:string; descricao:string; quantidade:string; valor_unitario:string; desconto:string };

const statusLabel:Record<string,string>={
  AGUARDANDO_CLIENTE:"AGUARDANDO PAGT.",
  EM_NEGOCIACAO:"EM NEGOCIAÇÃO",
};

const statusOrcamento=Object.entries(statusLabel).map(([value,label])=>({value,label}));

function moedaProduto(valor:string|number|null){
  if(valor==null||valor==="")return "Sem valor";
  return Number(valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

function produtoLabel(p:Produto){
  return [
    p.codigo,
    p.nome,
    p.tamanho||"SEM TAMANHO",
    moedaProduto(p.preco)
  ].join(" — ");
}

export default function OrcamentosPage(){
  const [orcamentos,setOrcamentos]=useState<Orcamento[]>([]);
  const [clientes,setClientes]=useState<Cliente[]>([]);
  const [vendedores,setVendedores]=useState<Vendedor[]>([]);
  const [produtos,setProdutos]=useState<Produto[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"novo"|"editar"|"aprovar"|null>(null);
  const [selecionado,setSelecionado]=useState<Orcamento|null>(null);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [compartilhando,setCompartilhando]=useState(false);
  const [form,setForm]=useState<any>({
    cliente_id:"",cliente_nome:"",vendedor_id:"",equipe_empresa:"",prazo_dias_uteis:"10",observacoes:"",desconto_tipo:"VALOR",desconto_valor:"0",itens:[]
  });
  const [aprovacao,setAprovacao]=useState<any>({forma_pagamento:"PIX",parcelas_cartao:"1",reposicao:false,valor_recebido:"",data_pagamento:dataPagamentoHoje(),recebimento_conferido:false,comprovante:null});
  const [linkProcessoAberto,setLinkProcessoAberto]=useState(false);
  const [carregado,setCarregado]=useState(false);

  async function carregar(){
    const r=await fetch("/api/orcamentos",{cache:"no-store"});
    const d=await r.json();
    setOrcamentos((d.orcamentos??[]).map((o:Orcamento)=>({...o,status:statusOrcamentoNormalizado(o.status)})));
    setClientes(d.clientes??[]);
    setVendedores(d.vendedores??[]);
    setProdutos(d.produtos??[]);
    setCarregado(true);
  }
  useEffect(()=>{carregar()},[]);

  const filtrados=useMemo(()=>{
    const normalizar=(valor:unknown)=>String(valor??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
    const q=normalizar(busca.trim());
    if(!q)return orcamentos;
    return orcamentos.filter(o=>[o.numero,o.cliente_nome,o.equipe_empresa,o.vendedor_nome,statusLabel[o.status||""]]
      .filter(Boolean).some(v=>normalizar(v).includes(q)));
  },[orcamentos,busca]);

  function novo(){
    setErro("");
    setForm({cliente_id:"",cliente_nome:"",vendedor_id:"",equipe_empresa:"",prazo_dias_uteis:"10",observacoes:"",desconto_tipo:"VALOR",desconto_valor:"0",itens:[]});
    setModal("novo");
  }

  function escolherCliente(id:string){
    const c=clientes.find(x=>x.id===id);
    setForm((f:any)=>({...f,cliente_id:id,cliente_nome:c?.nome??"",equipe_empresa:c?.equipe_empresa??f.equipe_empresa}));
  }

  function addItem(){
    const item:ItemForm={produto_id:"",produto_busca:"",descricao:"",quantidade:"1",valor_unitario:"",desconto:"0"};
    setForm((f:any)=>({...f,itens:[...f.itens,item]}));
  }

  function alterarItem(index:number,campo:keyof ItemForm,valor:string){
    setForm((f:any)=>{
      const itens=[...f.itens];
      itens[index]={...itens[index],[campo]:valor};
      if(campo==="produto_id"){
        const p=produtos.find(x=>x.id===valor);
        if(p){
          itens[index].produto_busca=produtoLabel(p);
          if(!String(itens[index].descricao||"").trim()){
            itens[index].descricao=p.nome;
          }
          itens[index].valor_unitario=p.preco==null?"":String(p.preco);
        }
      }
      return {...f,itens};
    });
  }

  function buscarProdutoItem(index:number,valor:string){
    setForm((f:any)=>{
      const itens=[...f.itens];
      const atual={...itens[index],produto_busca:valor};
      const termo=valor.trim().toLowerCase();
      const encontrado=produtos.find(p=>
        produtoLabel(p).toLowerCase()===termo ||
        String(p.codigo).toLowerCase()===termo
      );

      if(encontrado){
        atual.produto_id=encontrado.id;
        atual.produto_busca=produtoLabel(encontrado);
        if(!String(atual.descricao||"").trim()){
          atual.descricao=encontrado.nome;
        }
        atual.valor_unitario=encontrado.preco==null?"":String(encontrado.preco);
      }else{
        atual.produto_id="";
      }

      itens[index]=atual;
      return {...f,itens};
    });
  }

  async function removerItem(index:number){
    if(!await confirmarExclusao("Excluir este item do pedido? A alteração será aplicada ao salvar."))return;
    setForm((f:any)=>({...f,itens:f.itens.filter((_:any,i:number)=>i!==index)}));
  }

  const calculo=useMemo(()=>{
    try{return {...calcularDescontoOrcamento(form.itens,form.desconto_tipo||"VALOR",form.desconto_valor||0),erro:""};}
    catch(error:any){return {subtotal:0,desconto:0,total:0,erro:error.message};}
  },[form.itens,form.desconto_tipo,form.desconto_valor]);
  const total=calculo.total;

  async function salvar(e:FormEvent){
    e.preventDefault();if(calculo.erro){setErro(calculo.erro);return;}setSalvando(true);setErro("");
    const editando=modal==="editar"&&selecionado;
    const r=await fetch(editando?"/api/orcamentos/"+selecionado.id:"/api/orcamentos",{
      method:editando?"PUT":"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(form)
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??(editando?"Não foi possível editar o orçamento.":"Não foi possível criar o orçamento."));setSalvando(false);return}
    if(d.existente&&d.id){window.location.href="/orcamentos?processo="+encodeURIComponent(d.id);return;}
    setModal(null);setSalvando(false);await carregar();
  }

  async function compartilharWhatsapp(){
    if(!selecionado||compartilhando)return;
    if(calculo.erro){setErro(calculo.erro);return;}
    if((form.fase||"ORCAMENTO")!=="ORCAMENTO"){
      alert("Este registro já está como venda/pedido e não pode mais ser compartilhado como orçamento.");
      return;
    }

    setCompartilhando(true);
    setErro("");

    // Salva primeiro o que está atualmente no modal para o PDF refletir
    // exatamente os dados que o vendedor está vendo.
    const salvarAtual=await fetch("/api/orcamentos/"+selecionado.id,{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(form)
    });
    const dadosSalvar=await salvarAtual.json().catch(()=>({}));
    if(!salvarAtual.ok){
      setCompartilhando(false);
      setErro(dadosSalvar.erro??"Não foi possível salvar o orçamento antes do compartilhamento.");
      return;
    }

    const r=await fetch("/api/orcamentos/"+selecionado.id+"/compartilhar-whatsapp",{
      method:"POST"
    });
    const d=await r.json().catch(()=>({}));
    setCompartilhando(false);

    if(!r.ok){
      setErro(d.erro??"Não foi possível compartilhar o orçamento no WhatsApp.");
      return;
    }

    alert("Orçamento #"+selecionado.numero+" enviado para a conversa do cliente no WhatsApp.");
    await carregar();
  }

  async function enviarPdfDaLista(o:Orcamento){
    if(!window.confirm("Enviar o PDF do orçamento #"+o.numero+" pelo WhatsApp integrado do cliente?"))return;
    try{
      const r=await fetch("/api/orcamentos/"+o.id+"/compartilhar-whatsapp",{method:"POST"});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){alert(d.erro||"Não foi possível enviar o PDF pelo WhatsApp.");return;}
      alert("PDF do orçamento #"+o.numero+" enviado na conversa do cliente no sistema.");
      await carregar();
    }catch{
      alert("Falha de conexão ao enviar o PDF. Confira a conversa antes de tentar novamente.");
    }
  }

  async function abrirEditar(o:Orcamento){
    setSelecionado(o);setErro("");
    const r=await fetch("/api/orcamentos/"+o.id,{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível carregar o orçamento.");return}
    const x=d.orcamento;
    setForm({
      fase:x.fase||"ORCAMENTO",
      status:statusOrcamentoNormalizado(x.status),
      cliente_id:x.cliente_id||"",
      cliente_nome:x.cliente_nome||"",
      vendedor_id:x.vendedor_id||"",
      equipe_empresa:x.equipe_empresa||"",
      prazo_dias_uteis:String(x.prazo_dias_uteis||""),
      observacoes:x.observacoes||"",
      ...descontoParaEdicao(x),
      itens:(x.itens||[]).map((i:any)=>({
        produto_id:i.produto_id||"",
        produto_busca:produtos.find(p=>p.id===i.produto_id)?produtoLabel(produtos.find(p=>p.id===i.produto_id)!):"",
        descricao:i.descricao||"",
        quantidade:String(i.quantidade||1),
        valor_unitario:String(i.valor_unitario||0),
        desconto:"0"
      }))
    });
    setModal("editar");
  }

  useEffect(()=>{
    if(linkProcessoAberto||!carregado)return;
    const params=new URLSearchParams(window.location.search);
    const conversaId=params.get("conversa");
    if(conversaId){
      setLinkProcessoAberto(true);
      (async()=>{
        try{
          const r=await fetch("/api/whatsapp/conversas/"+encodeURIComponent(conversaId)+"/gerar-orcamento"+(params.get("novo")==="1"?"?novo=1":""),{cache:"no-store"});
          const d=await r.json();
          if(!r.ok||!d.ok)throw Error(d.erro||"Não foi possível abrir o formulário desta conversa.");
          if(d.existente){
            if(d.fase!=="ORCAMENTO"){window.location.href="/vendas?processo="+encodeURIComponent(d.id);return;}
            const alvo=orcamentos.find(o=>o.id===d.id);
            if(!alvo)throw Error("Orçamento vinculado não encontrado na lista.");
            await abrirEditar(alvo);
          }else{
            setErro("");
            setClientes(lista=>lista.some(c=>c.id===d.cliente.id)?lista:[...lista,d.cliente]);
            setForm({cliente_id:d.cliente.id,cliente_nome:d.cliente.nome,vendedor_id:d.vendedor_id||"",equipe_empresa:d.cliente.equipe_empresa||"",prazo_dias_uteis:"10",observacoes:"",desconto_tipo:"VALOR",desconto_valor:"0",itens:[],whatsapp_thread_id:d.whatsapp_thread_id,novo_orcamento:d.novo_orcamento,processo_anterior_id:d.processo_anterior_id||null,solicitacao_id:crypto.randomUUID()});
            setModal("novo");
          }
          window.history.replaceState({},"","/orcamentos");
        }catch(error:any){setErro(error?.message||"Não foi possível abrir o orçamento.");}
      })();
      return;
    }
    const processoId=params.get("processo");
    if(!processoId){setLinkProcessoAberto(true);return}
    const alvo=orcamentos.find(o=>o.id===processoId);
    setLinkProcessoAberto(true);
    if(alvo){
      abrirEditar(alvo);
      window.history.replaceState({}, "", "/orcamentos");
    }
  },[orcamentos,produtos,linkProcessoAberto,carregado]);

  async function atualizarStatus(o:Orcamento,status:string){
    if(status==="APROVADO"){abrirAprovar(o);return;}
    const anterior=o.status||"EM_NEGOCIACAO";
    setOrcamentos(lista=>lista.map(item=>item.id===o.id?{...item,status}:item));

    const r=await fetch("/api/orcamentos/"+o.id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({status})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      setOrcamentos(lista=>lista.map(item=>item.id===o.id?{...item,status:anterior}:item));
      alert(d.erro??"Não foi possível alterar o status.");
      return;
    }
    await carregar();
  }

  async function atualizarVendedor(o:Orcamento,vendedorId:string){
    const anterior=o.vendedor_id||"";
    setOrcamentos(lista=>lista.map(item=>item.id===o.id?{
      ...item,
      vendedor_id:vendedorId||null,
      vendedor_nome:vendedores.find(v=>v.id===vendedorId)?.nome||null
    }:item));

    const r=await fetch("/api/orcamentos/"+o.id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({vendedor_id:vendedorId||null})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      setOrcamentos(lista=>lista.map(item=>item.id===o.id?{
        ...item,
        vendedor_id:anterior||null,
        vendedor_nome:vendedores.find(v=>v.id===anterior)?.nome||o.vendedor_nome
      }:item));
      alert(d.erro??"Não foi possível trocar o vendedor.");
      return;
    }
    await carregar();
  }

  async function excluir(o:Orcamento){
    const r=await fetch("/api/orcamentos/"+o.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível excluir a solicitação.");return}
    await carregar();
  }

  function abrirAprovar(o:Orcamento){
    setSelecionado(o);setErro("");setAprovacao({forma_pagamento:"PIX",parcelas_cartao:"1",reposicao:false,valor_recebido:"",data_pagamento:dataPagamentoHoje(),recebimento_conferido:false,comprovante:null});setModal("aprovar");
  }

  async function aprovar(e:FormEvent){
    e.preventDefault();
    if(!selecionado||salvando)return;
    const valor=Number(String(aprovacao.valor_recebido||"").replace(/\D/g,""))/100;
    if(aprovacao.comprovante&&valor<=0){setErro("Informe o valor recebido para anexar o comprovante.");return;}
    setSalvando(true);setErro("");
    try{
      const {comprovante,...dados}=aprovacao;
      const form=new FormData();
      form.append("dados",JSON.stringify({...dados,valor_recebido:valor}));
      if(comprovante)form.append("comprovante",comprovante);
      const r=await fetch("/api/orcamentos/"+selecionado.id+"/aprovar",{method:"POST",body:form});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){setErro(d.erro??"Não foi possível aprovar.");return;}
      setModal(null);await carregar();
    }catch{setErro("Não foi possível confirmar a aprovação. Confira o pedido e seus pagamentos antes de tentar novamente.");}
    finally{setSalvando(false);}
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Orçamentos</h1><p className="muted">Propostas ainda não convertidas em venda.</p></div>
      <button className="primary" onClick={novo} data-ui-action="add">+ Novo Orçamento</button>
    </div>

    {erro&&!modal?<div className="login-error" role="alert">{erro}</div>:null}

    <ResumoComercial className="summary-strip">
      <div><span>Total de Orçamentos</span><strong>{orcamentos.length}</strong></div>
      <div><span>Em negociação</span><strong>{orcamentos.filter(o=>o.status==="EM_NEGOCIACAO").length}</strong></div>
      <div><span>Aguardando pagt.</span><strong>{orcamentos.filter(o=>o.status==="AGUARDANDO_CLIENTE").length}</strong></div>
      <div><span>Valor em Orçamentos</span><strong>{orcamentos.reduce((s,o)=>s+Number(o.valor_total||0),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
    </ResumoComercial>

    <div className="toolbar"><input className="search" placeholder="Buscar por número, cliente, equipe ou vendedor..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")} data-ui-action="neutral">Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())} data-ui-action="neutral">Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Equipe/Empresa</th><th>Nº</th><th>Cliente</th><th>Vendedor</th><th>Contato</th><th>Data</th><th>Status</th><th>Peças</th><th>Prazo</th><th>Total</th><th>Ações</th>
    </tr></thead><tbody>
      {filtrados.map(o=><tr key={o.id}>
        <td data-label="Equipe/Empresa"><strong>{o.equipe_empresa||"-"}</strong></td>
        <td data-label="Nº"><strong>#{o.numero}</strong></td>
        <td data-label="Cliente"><strong>{o.cliente_nome||"-"}</strong>{o.cliente_cpf_cnpj?<small className="muted" style={{display:"block",marginTop:2}}>CPF/CNPJ: {o.cliente_cpf_cnpj}</small>:null}</td>
        <td data-label="Vendedor">
          <select
            value={o.vendedor_id||""}
            onChange={e=>atualizarVendedor(o,e.target.value)}
            aria-label={"Vendedor responsável do orçamento #"+o.numero}
          >
            <option value="">Sem vendedor</option>
            {vendedores.map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}
          </select>
        </td>
        <td data-label="Contato">
          {o.cliente_whatsapp?<a
            className="bp-whatsapp-circle" data-ui-action="neutral" data-ui-icon="true"
            href={"/whatsapp?wa="+encodeURIComponent(String(o.cliente_whatsapp).replace(/\D/g,""))}
            aria-label={"Abrir conversa de "+(o.cliente_nome||"cliente")}
            title="Abrir conversa no What's App do sistema"
          >
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M16 4.2A11.5 11.5 0 0 0 6.2 21.7L4.5 27.8l6.3-1.6A11.5 11.5 0 1 0 16 4.2Z"/>
              <path d="M12.4 10.1c-.3-.7-.7-.7-1-.7h-.8c-.3 0-.7.1-1 .5-.4.4-1.4 1.3-1.4 3.2s1.4 3.7 1.6 4c.2.3 2.7 4.3 6.7 5.8 3.3 1.2 4 .9 4.7.8.7-.1 2.3-1 2.6-1.8.3-.9.3-1.6.2-1.8-.1-.2-.4-.3-.8-.5l-2.4-1.1c-.4-.2-.7-.3-1 .3-.3.5-1.1 1.4-1.4 1.7-.3.3-.5.3-1 .1-.4-.2-1.8-.7-3.4-2.1-1.3-1.1-2.1-2.5-2.3-2.9-.2-.4 0-.6.2-.8l.7-.8c.2-.3.3-.5.5-.8.2-.3.1-.6 0-.8l-1.1-2.3Z"/>
            </svg>
          </a>:"-"}
        </td>
        <td data-label="Data">{new Date(o.data_criacao).toLocaleDateString("pt-BR")}</td>
        <td data-label="Status">
          <select
            value={o.status||"EM_NEGOCIACAO"}
            onChange={e=>atualizarStatus(o,e.target.value)}
            aria-label={"Status do orçamento #"+o.numero}
          >
            {statusOrcamento.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}
            <option value="APROVADO">APROVADO</option>
          </select>
        </td>
        <td data-label="Peças">{Number(o.quantidade_pecas||0).toLocaleString("pt-BR")}</td>
        <td data-label="Prazo">{o.prazo_dias_uteis?o.prazo_dias_uteis+" dias úteis":"-"}</td>
        <td data-label="Total">{Number(o.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td className="actions" data-label="Ações">
          <div className="bp-actions-cell">
            <ActionsMenu items={[
              {label:"Ver PDF",icon:"view" as const,tone:"black" as const,onClick:()=>window.open("/api/orcamentos/"+o.id+"/pdf","_blank")},
              {label:"Enviar PDF",icon:"whatsapp" as const,tone:"success" as const,onClick:()=>enviarPdfDaLista(o)},
              {label:"Editar",icon:"edit",tone:"primary",onClick:()=>abrirEditar(o)},
              {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Confirmar Exclusão",confirmMessage:'Tem certeza que deseja excluir a solicitação de orçamento #'+o.numero+' de '+(o.cliente_nome||"cliente")+'? Esta ação removerá a solicitação da listagem e não pode ser desfeita.',onClick:()=>excluir(o)}
            ]}/>
          </div>
        </td>
      </tr>)}
      {!filtrados.length&&<tr><td colSpan={11} className="empty">Nenhum orçamento encontrado.</td></tr>}
    </tbody></table></div>

    {(modal==="novo"||modal==="editar")&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal large" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="editar"?"Editar orçamento #"+selecionado?.numero:"Novo orçamento"}</h2><button onClick={()=>setModal(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button></div>
        <form onSubmit={salvar}>
          <div className="form-grid">
            {modal==="editar"?<label>Fase<select value={form.fase||"ORCAMENTO"} onChange={e=>setForm({...form,fase:e.target.value})}><option value="ORCAMENTO">Orçamento</option><option value="VENDA">Venda</option></select></label>:null}
            {modal==="editar"?<label>Status
              <select value={form.status||"EM_NEGOCIACAO"} onChange={e=>setForm({...form,status:e.target.value})}>
                {statusOrcamento.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>:null}
            {modal==="novo"?<label className="span2">Nome do cliente *<select required disabled={Boolean(form.whatsapp_thread_id)} value={form.cliente_id} onChange={e=>escolherCliente(e.target.value)}><option value="">Selecione</option>{clientes.map(c=><option key={c.id} value={c.id}>{c.nome}{c.cpf_cnpj?" — "+c.cpf_cnpj:""}</option>)}</select></label>:null}
            {modal==="editar"?<label className="span2">Nome do cliente
              <input required value={form.cliente_nome||""} onChange={e=>setForm({...form,cliente_nome:e.target.value})}/>
            </label>:null}
            <label>Vendedor *<select required value={form.vendedor_id} onChange={e=>setForm({...form,vendedor_id:e.target.value})}><option value="">Selecione</option>{vendedores.map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>
            <label>Equipe / Empresa<input value={form.equipe_empresa} onChange={e=>setForm({...form,equipe_empresa:e.target.value})}/></label>
            <label>Prazo em dias úteis<input type="number" min="1" value={form.prazo_dias_uteis} onChange={e=>setForm({...form,prazo_dias_uteis:e.target.value})}/></label>
          </div>

          <div className="page-head bs-page-head" style={{marginTop:22,marginBottom:10}}><h3 style={{margin:0}}>Produtos</h3><button type="button" onClick={addItem} data-ui-action="add">+ Adicionar Produto</button></div>
          {form.itens.map((i:ItemForm,index:number)=><div key={index} className="form-grid" style={{marginBottom:12}}>
            <label className="span2">Produto
              <input
                list={"produtos-orcamento-"+index}
                placeholder="Digite código, produto ou tamanho..."
                value={i.produto_busca||""}
                onChange={e=>buscarProdutoItem(index,e.target.value)}
                autoComplete="off"
              />
              <datalist id={"produtos-orcamento-"+index}>
                {produtos.map(p=><option key={p.id} value={produtoLabel(p)}/>)}
              </datalist>
              {i.produto_id?(()=>{
                const p=produtos.find(x=>x.id===i.produto_id);
                return p?<small className="muted">Selecionado: <strong>{p.codigo} — {p.nome}</strong> · {p.tamanho||"Sem tamanho"} · {moedaProduto(p.preco)}</small>:null;
              })():<small className="muted">Pesquise por código, nome do produto ou tamanho.</small>}
            </label>
            <label>Quantidade<input type="number" step="0.001" min="0.001" value={i.quantidade} onChange={e=>alterarItem(index,"quantidade",e.target.value)}/></label>
            <label className="span2">Descrição<input value={i.descricao} onChange={e=>alterarItem(index,"descricao",e.target.value)}/></label>
            <label>Valor unitário<input type="number" step="0.01" min="0" value={i.valor_unitario} onChange={e=>alterarItem(index,"valor_unitario",e.target.value)}/></label>
            <div style={{display:"flex",alignItems:"end"}}><button type="button" className="danger-link" onClick={()=>removerItem(index)} data-ui-action="delete">Remover</button></div>
          </div>)}

          {!form.itens.length&&<p className="muted">Adicione pelo menos um produto.</p>}

          <div className="form-grid" style={{marginTop:16}}>
            <label>Tipo de desconto<select value={form.desconto_tipo||"VALOR"} onChange={e=>setForm({...form,desconto_tipo:e.target.value})}><option value="VALOR">Valor em reais (R$)</option><option value="PERCENTUAL">Percentual (%)</option></select></label>
            <label>{form.desconto_tipo==="PERCENTUAL"?"Desconto geral (%)":"Desconto geral (R$)"}<input type="number" min="0" max={form.desconto_tipo==="PERCENTUAL"?100:undefined} step="0.01" value={form.desconto_valor??"0"} onChange={e=>setForm({...form,desconto_valor:e.target.value})}/></label>
          </div>
          {calculo.erro?<p className="login-error" role="alert">{calculo.erro}</p>:<div style={{marginTop:16}}>
            <p>Subtotal: {calculo.subtotal.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
            <p>Desconto: {calculo.desconto.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
          </div>}
          <h3>Total: {total.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</h3>
          <label>Observações<textarea rows={4} value={form.observacoes} onChange={e=>setForm({...form,observacoes:e.target.value})}/></label>
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={()=>setModal(null)} data-ui-action="neutral">Cancelar</button>
            {modal==="editar"&&selecionado?<a className="button-secondary" href={"/api/orcamentos/"+selecionado.id+"/pdf"} target="_blank" rel="noopener noreferrer" data-ui-action="neutral">Abrir PDF</a>:null}
            {modal==="editar"&&(form.fase||"ORCAMENTO")==="ORCAMENTO"?<button
              type="button"
              className="button-secondary"
              disabled={salvando||compartilhando}
              onClick={compartilharWhatsapp}
             title={"Compartilhar no Chat"} data-ui-action="neutral">
              {compartilhando?"Enviando...":"Enviar no chat"}
            </button>:null}
            <button className="primary" type="submit" disabled={salvando||compartilhando} title={"Salvar alterações"} data-ui-action={modal==="novo"?"add":"neutral"}>{salvando?"Salvando...":modal==="editar"?"Salvar":"Criar orçamento"}</button>
          </div>
        </form>
      </div>
    </div>}

    {modal==="aprovar"&&selecionado&&<div className="modal-backdrop" onMouseDown={()=>!salvando&&setModal(null)}>
      <div className="modal quote-approval" role="dialog" aria-modal="true" aria-labelledby="approval-title" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <div><h2 id="approval-title">Aprovar orçamento #{selecionado.numero}</h2><p className="muted">{selecionado.equipe_empresa||selecionado.cliente_nome||"Confirmar pedido"}</p></div>
          <button type="button" aria-label="Fechar aprovação" disabled={salvando} onClick={()=>setModal(null)} data-ui-icon="true" data-ui-action="neutral">✕</button>
        </div>
        <form onSubmit={aprovar}>
          <div className="quote-approval-body">
            <div className="quote-approval-total"><span>Total do orçamento</span><strong>{moedaProduto(selecionado.valor_total)}</strong></div>
            <p className="quote-approval-intro">O orçamento será convertido em pedido, mantendo o número, na etapa <strong>Layout em desenvolvimento</strong>.</p>
            <div className="quote-approval-grid">
              <label>Forma de pagamento<select value={aprovacao.forma_pagamento} onChange={e=>setAprovacao({...aprovacao,forma_pagamento:e.target.value})}>{FORMAS_PAGAMENTO.map(forma=><option key={forma.value} value={forma.value}>{forma.label}</option>)}</select></label>
              <label>Data do pagamento<input required={Boolean(aprovacao.valor_recebido)} type="date" max={dataPagamentoHoje()} value={aprovacao.data_pagamento} onChange={e=>setAprovacao({...aprovacao,data_pagamento:e.target.value})}/></label>
              <label>Valor recebido<input autoFocus inputMode="numeric" placeholder="R$ 0,00" value={aprovacao.valor_recebido} onChange={e=>{
                const digitos=e.target.value.replace(/\D/g,"");
                setAprovacao({...aprovacao,valor_recebido:digitos?(Number(digitos)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"",recebimento_conferido:false,comprovante:null});
              }}/><small className="muted">Opcional. Deixe vazio para aprovar sem registrar pagamento.</small></label>
              {aprovacao.forma_pagamento==="CARTAO"&&<label>Parcelas<select value={aprovacao.parcelas_cartao} onChange={e=>setAprovacao({...aprovacao,parcelas_cartao:e.target.value})}><option value="1">1x sem juros</option><option value="2">2x sem juros</option><option value="3">3x sem juros</option></select></label>}
            </div>
            <label style={{display:"grid",gap:6,marginTop:14}}>Comprovante (opcional)
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={salvando} onChange={e=>{
                const arquivo=e.target.files?.[0]||null;
                if(arquivo&&arquivo.size>10*1024*1024){setErro("O comprovante deve ter no máximo 10 MB.");e.target.value="";setAprovacao({...aprovacao,comprovante:null});return;}
                setErro("");setAprovacao({...aprovacao,comprovante:arquivo});
              }}/>
              <small className="muted">PDF, JPG ou PNG, até 10 MB. Será salvo no pagamento do pedido.</small>
            </label>
            <label className="payment-check"><input type="checkbox" checked={aprovacao.reposicao} onChange={e=>setAprovacao({...aprovacao,reposicao:e.target.checked})}/><span>Este pedido é reposição</span></label>
            {Number(String(aprovacao.valor_recebido||"").replace(/\D/g,""))>0?<label className="payment-check payment-confirm"><input type="checkbox" checked={aprovacao.recebimento_conferido} onChange={e=>setAprovacao({...aprovacao,recebimento_conferido:e.target.checked})}/><span>Confirmo que conferi o recebimento efetivo deste valor.</span></label>:null}
            <p className="quote-approval-note">{aprovacao.reposicao?"Reposição pode seguir para produção sem exigência de pagamento integral.":"A liberação da produção segue as condições de pagamento do pedido."}</p>
            {erro&&<div role="alert" className="login-error">{erro}</div>}
          </div>
          <div className="modal-footer"><button type="button" className="button-secondary" disabled={salvando} onClick={()=>setModal(null)} data-ui-action="neutral">Cancelar</button><button className="primary" type="submit" disabled={salvando||(Number(String(aprovacao.valor_recebido||"").replace(/\D/g,""))>0&&!aprovacao.recebimento_conferido)} data-ui-action="neutral">{salvando?"Aprovando...":"Aprovar pedido"}</button></div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}





