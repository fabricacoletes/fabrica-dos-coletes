"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Venda = {
  id:string; numero:number; data_fechamento:string|null; data_prevista_entrega:string|null; data_aprovacao_layout:string|null;
  status:string|null; valor_total:string|number; valor_pago:string|number; valor_entrada_acordado?:string|number|null; status_financeiro:string|null;
  forma_pagamento:string|null; parcelas_cartao:number|null; reposicao:boolean; equipe_empresa:string|null;
  cliente_nome:string|null; cliente_whatsapp:string|null; vendedor_id:string|null; vendedor_nome:string|null; quantidade_pecas:string|number;
  liberacao_financeira_manual:boolean; liberacao_financeira_motivo:string|null; atualizado_em:string;
};
type Vendedor = { id:string; nome:string; ativo:boolean };
type Produto = { id:string; codigo:string; nome:string; preco:string|number|null; tamanho:string|null };

type Pagamento = {
  id:string; forma:string; valor:string|number; parcelas:number|null; comprovante_nome:string|null;
  observacao:string|null; criado_em:string; registrado_por_nome:string|null;
};

const statusLabel:Record<string,string>={
  LAYOUT_APROVACAO:"Layout Aprovação",
  PRENSA:"Prensa",
  COSTURA:"Costura",
  MATERIAL_EM_LOJA:"Material em Loja",
  ENTREGUE:"Entregue",
  CANCELADA:"Cancelada",
};

export default function VendasPage(){
  const [vendas,setVendas]=useState<Venda[]>([]);
  const [vendedores,setVendedores]=useState<Vendedor[]>([]);
  const [produtos,setProdutos]=useState<Produto[]>([]);
  const [busca,setBusca]=useState("");
  const [filtroStatus,setFiltroStatus]=useState("");
  const [selecionada,setSelecionada]=useState<Venda|null>(null);
  const [pagamentos,setPagamentos]=useState<Pagamento[]>([]);
  const [modal,setModal]=useState<"editar"|null>(null);
  const [abaVenda,setAbaVenda]=useState<"cliente"|"pedido"|"arquivos"|"pagamentos">("pedido");
  const [detalheVenda,setDetalheVenda]=useState<any>(null);
  const [estadoDetalhe,setEstadoDetalhe]=useState<"carregando"|"pronto"|"erro">("carregando");
  const detalheRequestRef=useRef(0);
  const [arquivoForm,setArquivoForm]=useState<any>({arquivo:null,categoria:"OUTRO",observacao:""});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const paymentProofRef=useRef<HTMLInputElement>(null);
  const paymentRequestRef=useRef<string|null>(null);
  const [form,setForm]=useState<any>({forma:"PIX",valor:"",parcelas:"1",observacao:"",comprovante:null});
  const [editForm,setEditForm]=useState<any>({
    equipe_empresa:"",vendedor_id:"",status:"LAYOUT_APROVACAO",valor_total:"0",observacoes:"",data_prevista_entrega:"",
    cliente:{nome:"",whatsapp:"",telefone:"",email:"",cpf_cnpj:"",equipe_empresa:""},
    itens:[]
  });
  const [linkProcessoAberto,setLinkProcessoAberto]=useState(false);
  const statusRequestRef=useRef(false);
  const [statusOcupado,setStatusOcupado]=useState(false);
  const [statusBloqueado,setStatusBloqueado]=useState(true);
  const [erroStatus,setErroStatus]=useState("");

  async function carregar(){
    const [rv,rr,rp]=await Promise.all([
      fetch("/api/vendas",{cache:"no-store"}),
      fetch("/api/vendedores",{cache:"no-store"}),
      fetch("/api/produtos",{cache:"no-store"})
    ]);
    const [dv,dr,dp]=await Promise.all([rv.json(),rr.json(),rp.json()]);
    if(!rv.ok || !Array.isArray(dv.vendas)){
      setStatusBloqueado(true);
      throw new Error("Não foi possível atualizar as vendas. Atualize a lista antes de alterar status.");
    }
    setVendas(dv.vendas);
    setStatusBloqueado(false);
    setVendedores((dr.vendedores??[]).filter((v:Vendedor)=>v.ativo!==false));
    setProdutos(dp.produtos??[]);
  }

  async function atualizarStatus(){
    if(statusRequestRef.current)return;
    statusRequestRef.current=true;
    setStatusOcupado(true);
    try{await carregar();setErroStatus("");}
    catch{setStatusBloqueado(true);setErroStatus("Não foi possível atualizar as vendas. Atualize a lista antes de alterar status.");}
    finally{statusRequestRef.current=false;setStatusOcupado(false);}
  }

  useEffect(()=>{atualizarStatus()},[]);

  const filtradas=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    return vendas.filter(v=>{
      if(filtroStatus==="ATRASADOS"){
        if(!v.data_prevista_entrega||v.status==="ENTREGUE")return false;
        if(new Date(String(v.data_prevista_entrega).slice(0,10)+"T12:00:00").getTime()>=new Date().setHours(0,0,0,0))return false;
      }else if(filtroStatus && v.status!==filtroStatus)return false;
      if(!q)return true;
      return [v.numero,v.cliente_nome,v.equipe_empresa,v.vendedor_nome,statusLabel[v.status||""],v.status_financeiro]
        .filter(Boolean).some(x=>String(x).toLowerCase().includes(q));
    });
  },[vendas,busca,filtroStatus]);

  async function alterarStatus(v:Venda,status:string){
    if(statusRequestRef.current || statusBloqueado || status===v.status)return;
    statusRequestRef.current=true;
    setStatusOcupado(true);
    setErroStatus("");
    try{
    const payload:any={status,status_anterior:v.status||"LAYOUT_APROVACAO"};

    if(
      status==="PRENSA" &&
      v.forma_pagamento==="PIX" &&
      !v.reposicao &&
      Number(v.valor_pago||0)>0 &&
      (v.valor_entrada_acordado==null || Number(v.valor_pago||0)+0.005<Number(v.valor_entrada_acordado))
    ){
      const confirmar=confirm("A entrada acordada ainda não foi atingida. Deseja solicitar liberação manual para produção?");
      if(!confirmar){await carregar();return}
      const motivo=prompt("Informe o motivo da liberação manual:");
      if(!motivo?.trim()){alert("A liberação manual exige um motivo.");await carregar();return}
      payload.liberacao_financeira_manual=true;
      payload.liberacao_financeira_motivo=motivo.trim();
    }

    const r=await fetch("/api/processos/"+v.id+"/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(r.status===409 || r.status>=500){
      setStatusBloqueado(true);
      setErroStatus(r.status===409?"O status foi alterado por outro atendimento. Atualize a lista antes de salvar.":"Resposta incerta. Atualize a lista antes de alterar novamente.");
      return;
    }
    if(!r.ok){setErroStatus(d.erro??"Não foi possível alterar o status.");await carregar();return}
    await carregar();
    }catch{setStatusBloqueado(true);setErroStatus("Resposta incerta. Atualize a lista antes de alterar novamente.");}
    finally{statusRequestRef.current=false;setStatusOcupado(false);}
  }

  async function alterarVendedor(v:Venda,vendedorId:string){
    const anterior=v.vendedor_id||"";
    setVendas(lista=>lista.map(item=>item.id===v.id?{
      ...item,
      vendedor_id:vendedorId||null,
      vendedor_nome:vendedores.find(x=>x.id===vendedorId)?.nome||null
    }:item));

    const r=await fetch("/api/vendas/"+v.id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({vendedor_id:vendedorId||null})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      setVendas(lista=>lista.map(item=>item.id===v.id?{
        ...item,
        vendedor_id:anterior||null,
        vendedor_nome:vendedores.find(x=>x.id===anterior)?.nome||v.vendedor_nome
      }:item));
      alert(d.erro??"Não foi possível trocar o vendedor.");
      return;
    }
    await carregar();
  }

  function fecharPedido(){detalheRequestRef.current++;setModal(null);}

  async function abrirEdicao(v:Venda){
    const requestId=++detalheRequestRef.current;
    paymentRequestRef.current=null;
    setEstadoDetalhe("carregando");
    setDetalheVenda(null);
    setPagamentos([]);
    setArquivoForm({arquivo:null,categoria:"OUTRO",observacao:""});
    setSelecionada(v);
    setErro("");
    setAbaVenda("pedido");
    setEditForm({
      equipe_empresa:v.equipe_empresa||"",
      vendedor_id:v.vendedor_id||"",
      status:v.status||"LAYOUT_APROVACAO",
      valor_total:String(v.valor_total??0),
      observacoes:"",
      data_prevista_entrega:v.data_prevista_entrega?String(v.data_prevista_entrega).slice(0,10):"",
      cliente:{nome:v.cliente_nome||"",whatsapp:v.cliente_whatsapp||"",telefone:"",email:"",cpf_cnpj:"",equipe_empresa:v.equipe_empresa||""},
      itens:[]
    });
    setModal("editar");

    try{
    const r=await fetch("/api/vendas/"+v.id,{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    if(requestId!==detalheRequestRef.current)return;
    if(!r.ok||d.venda?.id!==v.id||!Array.isArray(d.itens))throw new Error(d.erro??"Não foi possível carregar os dados completos do pedido.");
    setDetalheVenda(d);
    setPagamentos(d.pagamentos??[]);
    if(d.venda){
      setSelecionada((atual:any)=>({...atual,...d.venda}));
      setEditForm({
        equipe_empresa:d.venda.equipe_empresa||"",
        vendedor_id:d.venda.vendedor_id||"",
        status:d.venda.status||"LAYOUT_APROVACAO",
        valor_total:String(d.venda.valor_total??0),
        valor_entrada_acordado:d.venda.valor_entrada_acordado==null?"":String(d.venda.valor_entrada_acordado),
        observacoes:d.venda.observacoes||"",
        data_prevista_entrega:d.venda.data_prevista_entrega?String(d.venda.data_prevista_entrega).slice(0,10):"",
        cliente:{
          nome:d.venda.cliente_nome||"",
          whatsapp:d.venda.cliente_whatsapp||"",
          telefone:d.venda.cliente_telefone||"",
          email:d.venda.cliente_email||"",
          cpf_cnpj:d.venda.cliente_cpf_cnpj||"",
          equipe_empresa:d.venda.cliente_equipe||""
        },
        itens:(d.itens??[]).map((i:any)=>({
          id:i.id,
          produto_id:i.produto_id||"",
          descricao:i.descricao||"",
          quantidade:String(i.quantidade??1),
          valor_unitario:String(i.valor_unitario??0),
          desconto:String(i.desconto??0)
        }))
      });
    }
    const total=Number(d.venda?.valor_total??v.valor_total??0);
    const pago=Number(d.venda?.valor_pago??v.valor_pago??0);
    setForm({forma:"PIX",valor:String(Math.max(0,total-pago)||""),parcelas:"1",observacao:"",comprovante:null});
    setEstadoDetalhe("pronto");
    }catch(e:any){
      if(requestId!==detalheRequestRef.current)return;
      setErro(e?.message??"Não foi possível carregar os dados completos do pedido.");
      setEstadoDetalhe("erro");
    }
  }

  useEffect(()=>{
    if(linkProcessoAberto||!vendas.length)return;
    const processoId=new URLSearchParams(window.location.search).get("processo");
    if(!processoId){setLinkProcessoAberto(true);return}
    const alvo=vendas.find(v=>v.id===processoId);
    setLinkProcessoAberto(true);
    if(alvo){
      abrirEdicao(alvo);
      window.history.replaceState({}, "", "/vendas");
    }
  },[vendas,linkProcessoAberto]);

  function adicionarItemVenda(){
    setEditForm((f:any)=>({...f,itens:[...(f.itens||[]),{
      produto_id:"",descricao:"",quantidade:"1",valor_unitario:"0",desconto:"0"
    }]}));
  }

  function alterarItemVenda(index:number,campo:string,valor:string){
    setEditForm((f:any)=>{
      const itens=[...(f.itens||[])];
      const atual={...itens[index],[campo]:valor};
      if(campo==="produto_id"){
        const produto=produtos.find(p=>p.id===valor);
        if(produto){
          atual.descricao=atual.descricao||produto.nome;
          atual.valor_unitario=produto.preco==null?"0":String(produto.preco);
        }
      }
      itens[index]=atual;
      return {...f,itens};
    });
  }

  function removerItemVenda(index:number){
    setEditForm((f:any)=>({...f,itens:(f.itens||[]).filter((_:any,i:number)=>i!==index)}));
  }

  function subtotalItemVenda(i:any){
    return Math.max(0,Number(i.quantidade||0)*Number(i.valor_unitario||0)-Number(i.desconto||0));
  }

  async function salvarEdicao(e:FormEvent){
    e.preventDefault();
    if(!selecionada||estadoDetalhe!=="pronto"||detalheVenda?.venda?.id!==selecionada.id||salvando)return;
    const requestId=detalheRequestRef.current;
    const vendaId=selecionada.id;
    setSalvando(true);setErro("");
    try{
    const r=await fetch("/api/vendas/"+vendaId,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...editForm,status_anterior:detalheVenda.venda.status||"LAYOUT_APROVACAO"})
    });
    const d=await r.json().catch(()=>({}));
    if(requestId!==detalheRequestRef.current)return;
    if(r.status===409){setEstadoDetalhe("erro");setErro("O status foi alterado por outro atendimento. Recarregue os dados do pedido antes de salvar.");return;}
    if(r.status>=500)throw new Error("Resposta de edição incerta; recarregue antes de continuar.");
    if(!r.ok){setErro(d.erro??"Não foi possível editar a venda.");return}
    setEstadoDetalhe("carregando");
    const detalhe=await fetch("/api/vendas/"+vendaId,{cache:"no-store"});
    const atualizado=await detalhe.json().catch(()=>({}));
    if(requestId!==detalheRequestRef.current)return;
    if(!detalhe.ok||atualizado.venda?.id!==vendaId||!Array.isArray(atualizado.itens)){
      setEstadoDetalhe("erro");
      setErro("Alterações salvas, mas não foi possível atualizar os detalhes. Recarregue o pedido antes de continuar.");
      return;
    }
    if(detalhe.ok){
      setDetalheVenda(atualizado);
      setPagamentos(atualizado.pagamentos??[]);
      if(atualizado.venda){
        setSelecionada((atual:any)=>({...atual,...atualizado.venda}));
        setEditForm({
          equipe_empresa:atualizado.venda.equipe_empresa||"",
          vendedor_id:atualizado.venda.vendedor_id||"",
          status:atualizado.venda.status||"LAYOUT_APROVACAO",
          valor_total:String(atualizado.venda.valor_total??0),
          valor_entrada_acordado:atualizado.venda.valor_entrada_acordado==null?"":String(atualizado.venda.valor_entrada_acordado),
          observacoes:atualizado.venda.observacoes||"",
          data_prevista_entrega:atualizado.venda.data_prevista_entrega?String(atualizado.venda.data_prevista_entrega).slice(0,10):"",
          cliente:{
            nome:atualizado.venda.cliente_nome||"",
            whatsapp:atualizado.venda.cliente_whatsapp||"",
            telefone:atualizado.venda.cliente_telefone||"",
            email:atualizado.venda.cliente_email||"",
            cpf_cnpj:atualizado.venda.cliente_cpf_cnpj||"",
            equipe_empresa:atualizado.venda.cliente_equipe||""
          },
          itens:(atualizado.itens??[]).map((i:any)=>({
            id:i.id,
            produto_id:i.produto_id||"",
            descricao:i.descricao||"",
            quantidade:String(i.quantidade??1),
            valor_unitario:String(i.valor_unitario??0),
            desconto:String(i.desconto??0)
          }))
        });
      }
    }
    setEstadoDetalhe("pronto");
    await carregar();
    }catch{
      if(requestId===detalheRequestRef.current){
        setEstadoDetalhe("erro");
        setErro("Não foi possível confirmar o estado do pedido. Recarregue os dados antes de tentar novamente.");
      }
    }finally{setSalvando(false);}
  }

  async function registrarPagamento(e:FormEvent){
    e.preventDefault();
    if(!selecionada||estadoDetalhe!=="pronto"||detalheVenda?.venda?.id!==selecionada.id||salvando)return;
    const requestId=detalheRequestRef.current,vendaId=selecionada.id;
    setSalvando(true);setErro("");
    try{
      const fd=new FormData();
      paymentRequestRef.current??=crypto.randomUUID();
      fd.set("solicitacao_id",paymentRequestRef.current);
      fd.set("forma",form.forma);fd.set("valor",form.valor);fd.set("parcelas",form.parcelas);fd.set("observacao",form.observacao);
      if(form.comprovante)fd.set("comprovante",form.comprovante);
      const r=await fetch("/api/processos/"+vendaId+"/pagamentos",{method:"POST",body:fd});
      const d=await r.json().catch(()=>({}));
      if(requestId!==detalheRequestRef.current)return;
      if(r.status>=500)throw new Error("Não foi possível confirmar o resultado da gravação. Recarregue o pedido antes de repetir a operação.");
      if(!r.ok){paymentRequestRef.current=null;setErro(d.erro??"Não foi possível registrar o pagamento.");return;}
      paymentRequestRef.current=null;
      setEstadoDetalhe("carregando");
      const detail=await fetch("/api/processos/"+vendaId+"/pagamentos",{cache:"no-store"});
      const dd=await detail.json().catch(()=>({}));
      if(requestId!==detalheRequestRef.current)return;
      if(!detail.ok||dd.processo?.id!==vendaId||!Array.isArray(dd.pagamentos))throw new Error("Pagamento registrado, mas os dados atualizados não puderam ser conferidos. Recarregue antes de continuar.");
      setPagamentos(dd.pagamentos);
      setSelecionada(atual=>atual?.id===vendaId?{...atual,valor_pago:dd.processo.valor_pago,status_financeiro:dd.processo.status_financeiro}:atual);
      setForm((f:any)=>({...f,valor:String(dd.processo.saldo??""),comprovante:null,observacao:""}));
      if(paymentProofRef.current)paymentProofRef.current.value="";
      setEstadoDetalhe("pronto");
      await carregar();
    }catch(e:any){
      if(requestId===detalheRequestRef.current){
        setEstadoDetalhe("erro");setErro(e?.message??"Não foi possível confirmar o pagamento. Recarregue o pedido antes de tentar novamente.");
      }
    }finally{setSalvando(false);}
  }

  async function aprovarLayout(){
    if(!selecionada||estadoDetalhe!=="pronto"||detalheVenda?.venda?.id!==selecionada.id||salvando)return;
    if(!window.confirm("Confirmar a aprovação manual do layout deste pedido? A aprovação não registra pagamento nem inicia produção."))return;
    const requestId=detalheRequestRef.current,vendaId=selecionada.id;
    setSalvando(true);setErro("");
    try{
      const r=await fetch("/api/processos/"+vendaId+"/aprovar-layout",{method:"POST"});
      const d=await r.json().catch(()=>({}));
      if(requestId!==detalheRequestRef.current)return;
      if(r.status>=500)throw new Error("Não foi possível confirmar o resultado da gravação. Recarregue o pedido antes de repetir a operação.");
      if(!r.ok){setErro(d.erro??"Não foi possível aprovar o layout.");return;}
      setSelecionada(v=>v?.id===vendaId?{...v,data_aprovacao_layout:d.data_aprovacao_layout}:v);
      await carregar();
    }catch(e:any){
      if(requestId===detalheRequestRef.current){setEstadoDetalhe("erro");setErro("Não foi possível confirmar a aprovação. Recarregue os dados antes de tentar novamente.");}
    }finally{setSalvando(false);}
  }

  async function anexarArquivo(e:FormEvent){
    e.preventDefault();
    if(!selecionada||estadoDetalhe!=="pronto"||detalheVenda?.venda?.id!==selecionada.id||!arquivoForm.arquivo||salvando)return;
    const requestId=detalheRequestRef.current,vendaId=selecionada.id;
    setSalvando(true);setErro("");
    try{
      const fd=new FormData();
      fd.set("arquivo",arquivoForm.arquivo);fd.set("categoria",arquivoForm.categoria);fd.set("observacao",arquivoForm.observacao);
      const r=await fetch("/api/processos/"+vendaId+"/arquivos",{method:"POST",body:fd});
      const d=await r.json().catch(()=>({}));
      if(requestId!==detalheRequestRef.current)return;
      if(r.status>=500)throw new Error("Não foi possível confirmar o resultado da gravação. Recarregue o pedido antes de repetir a operação.");
      if(!r.ok){setErro(d.erro??"Não foi possível anexar o arquivo.");return;}
      setEstadoDetalhe("carregando");
      const detail=await fetch("/api/vendas/"+vendaId,{cache:"no-store"});
      const dd=await detail.json().catch(()=>({}));
      if(requestId!==detalheRequestRef.current)return;
      if(!detail.ok||dd.venda?.id!==vendaId||!Array.isArray(dd.itens))throw new Error("Arquivo anexado, mas os dados atualizados não puderam ser conferidos. Recarregue antes de continuar.");
      setDetalheVenda(dd);
      setArquivoForm({arquivo:null,categoria:"OUTRO",observacao:""});
      setEstadoDetalhe("pronto");
    }catch(e:any){
      if(requestId===detalheRequestRef.current){setEstadoDetalhe("erro");setErro(e?.message??"Não foi possível confirmar o anexo. Recarregue o pedido antes de tentar novamente.");}
    }finally{setSalvando(false);}
  }

  function badgeFinanceiro(status:string|null){
    const s=status||"PENDENTE";
    return <span className={s==="PAGO"?"badge ok":s==="PARCIAL"?"badge partial":"badge off"}>{s==="PAGO"?"Pago":s==="PARCIAL"?"Parcial":"Pendente"}</span>;
  }

  function atraso(v:Venda){
    if(!v.data_prevista_entrega||v.status==="ENTREGUE")return false;
    return new Date(String(v.data_prevista_entrega).slice(0,10)+"T12:00:00").getTime()<new Date().setHours(0,0,0,0);
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>Vendas</h1><p className="muted">Pedidos aprovados, pagamentos e andamento da produção.</p></div>
      <button type="button" className="button-secondary" disabled={statusOcupado} onClick={atualizarStatus}>Atualizar vendas</button>
      <a className="primary" href="/orcamentos">Ver Orçamentos</a>
    </div>

    <div className="summary-strip">
      <div><span>Total de Vendas</span><strong>{vendas.length}</strong></div>
      <div><span>Em Produção</span><strong>{vendas.filter(v=>["PRENSA","COSTURA"].includes(v.status||"")).length}</strong></div>
      <div><span>Material em Loja</span><strong>{vendas.filter(v=>v.status==="MATERIAL_EM_LOJA").length}</strong></div>
      <div><span>Valor em Vendas</span><strong>{vendas.reduce((s,v)=>s+Number(v.valor_total||0),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
    </div>

    <div className="toolbar">
      <input className="search" placeholder="Buscar por número, cliente, equipe ou vendedor..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <select value={filtroStatus} onChange={e=>setFiltroStatus(e.target.value)} aria-label="Filtrar vendas por status">
        <option value="">Todos os status</option>
        <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
        <option value="PRENSA">Prensa</option>
        <option value="COSTURA">Costura</option>
        <option value="MATERIAL_EM_LOJA">Material em Loja</option>
        <option value="ENTREGUE">Entregue</option>
        <option value="CANCELADA">Cancelada</option>
        <option value="ATRASADOS">Atrasados</option>
      </select>
      <button type="button" className="button-secondary filter-clear" onClick={()=>{setBusca("");setFiltroStatus("")}}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    {erroStatus?<p role="alert">{erroStatus}</p>:null}
    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Equipe/Empresa</th><th>Nº</th><th>Cliente</th><th>Entrega</th>
      <th>Vendedor</th><th>Contato</th><th>Status</th><th>Peças</th><th>Financeiro</th><th>Pago</th><th>Total</th><th>Ações</th>
    </tr></thead><tbody>
      {filtradas.map(v=><tr key={v.id}>
        <td data-label="Equipe/Empresa"><strong>{v.equipe_empresa||"-"}</strong></td>
        <td data-label="Nº"><strong>#{v.numero}</strong>{atraso(v)?<div><span className="badge danger">Atrasado</span></div>:null}</td>
        <td data-label="Cliente"><strong>{v.cliente_nome||"-"}</strong></td>
        <td data-label="Entrega">{v.data_prevista_entrega?new Date(String(v.data_prevista_entrega).slice(0,10)+"T12:00:00").toLocaleDateString("pt-BR"):v.data_aprovacao_layout?"Aguardando produção":"Aguardando layout"}</td>
        <td data-label="Vendedor">
          <select
            value={v.vendedor_id||""}
            onChange={e=>alterarVendedor(v,e.target.value)}
            aria-label={"Vendedor responsável da venda #"+v.numero}
          >
            <option value="">Sem vendedor</option>
            {vendedores.map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}
          </select>
        </td>
        <td data-label="Contato">
          {v.cliente_whatsapp?<a
            className="bp-whatsapp-circle"
            href={"/whatsapp?wa="+encodeURIComponent(String(v.cliente_whatsapp).replace(/\D/g,""))}
            aria-label={"Abrir conversa de "+(v.cliente_nome||"cliente")}
            title="Abrir conversa no What's App do sistema"
          >
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M16 4.2A11.5 11.5 0 0 0 6.2 21.7L4.5 27.8l6.3-1.6A11.5 11.5 0 1 0 16 4.2Z"/>
              <path d="M12.4 10.1c-.3-.7-.7-.7-1-.7h-.8c-.3 0-.7.1-1 .5-.4.4-1.4 1.3-1.4 3.2s1.4 3.7 1.6 4c.2.3 2.7 4.3 6.7 5.8 3.3 1.2 4 .9 4.7.8.7-.1 2.3-1 2.6-1.8.3-.9.3-1.6.2-1.8-.1-.2-.4-.3-.8-.5l-2.4-1.1c-.4-.2-.7-.3-1 .3-.3.5-1.1 1.4-1.4 1.7-.3.3-.5.3-1 .1-.4-.2-1.8-.7-3.4-2.1-1.3-1.1-2.1-2.5-2.3-2.9-.2-.4 0-.6.2-.8l.7-.8c.2-.3.3-.5.5-.8.2-.3.1-.6 0-.8l-1.1-2.3Z"/>
            </svg>
          </a>:"-"}
        </td>
        <td data-label="Status">
          <select aria-label={"Status da venda #"+v.numero} disabled={statusOcupado||statusBloqueado} value={v.status||"LAYOUT_APROVACAO"} onChange={e=>alterarStatus(v,e.target.value)}>
            <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
            <option value="PRENSA">Prensa</option>
            <option value="COSTURA">Costura</option>
            <option value="MATERIAL_EM_LOJA">Material em Loja</option>
            <option value="ENTREGUE">Entregue</option>
            <option value="CANCELADA">Cancelada</option>
          </select>
          {v.liberacao_financeira_manual?<small className="muted" style={{display:"block",marginTop:4}}>Liberação financeira manual</small>:null}
        </td>
        <td data-label="Peças">{Number(v.quantidade_pecas||0).toLocaleString("pt-BR")}</td>
        <td data-label="Financeiro">{badgeFinanceiro(v.status_financeiro)}</td>
        <td data-label="Pago">{Number(v.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td data-label="Total">{Number(v.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td className="actions" data-label="Ações">
          <ActionsMenu items={[
            {label:"Abrir pedido",icon:"edit",onClick:()=>abrirEdicao(v)}
          ]}/>
        </td>
      </tr>)}
      {!filtradas.length&&<tr><td colSpan={12} className="empty">Nenhuma venda encontrada.</td></tr>}
    </tbody></table></div>

    {modal==="editar"&&selecionada&&<div className="modal-backdrop" style={{zIndex:200}} onMouseDown={()=>fecharPedido()}>
      <div className="modal large" onMouseDown={e=>e.stopPropagation()} style={{maxWidth:1180,maxHeight:"94vh",overflow:"auto"}}>
        <div className="modal-head">
          <div>
            <h2>Pedido #{selecionada.numero}</h2>
            <p className="muted" style={{margin:0}}>{selecionada.cliente_nome||"Cliente"} · {selecionada.equipe_empresa||"Sem equipe"}</p>
          </div>
          <button onClick={()=>fecharPedido()}>✕</button>
        </div>

        {estadoDetalhe==="carregando"?<p role="status">Carregando dados completos do pedido...</p>:null}
        {estadoDetalhe==="erro"?<div role="alert"><p className="login-error">{erro}</p><button type="button" onClick={()=>abrirEdicao(selecionada)}>Tentar novamente</button></div>:null}
        {estadoDetalhe==="pronto"&&detalheVenda?.venda?.id===selecionada.id?<>
        <div style={{display:"flex",gap:24,borderBottom:"1px solid #e5e7eb",marginBottom:18,padding:"0 4px"}}>
          {[
            ["cliente","Cliente"],
            ["pedido","Pedido"],
            ["arquivos","Arquivos"],
            ["pagamentos","Pagamentos"]
          ].map(([id,label])=><button
            key={id}
            type="button"
            onClick={()=>setAbaVenda(id as any)}
            style={{
              border:0,borderBottom:abaVenda===id?"3px solid #55d632":"3px solid transparent",
              background:"transparent",padding:"10px 4px",fontWeight:abaVenda===id?800:600,
              color:abaVenda===id?"#111827":"#64748b",borderRadius:0,cursor:"pointer"
            }}
          >{label}</button>)}
        </div>

        {abaVenda==="cliente"?<form onSubmit={salvarEdicao}>
          <div className="form-grid">
            <label className="span2">Cliente
              <input value={editForm.cliente?.nome||""} onChange={e=>setEditForm({...editForm,cliente:{...editForm.cliente,nome:e.target.value}})}/>
            </label>
            <label>WhatsApp
              <input value={editForm.cliente?.whatsapp||""} onChange={e=>setEditForm({...editForm,cliente:{...editForm.cliente,whatsapp:e.target.value}})}/>
            </label>
            <label>Telefone
              <input value={editForm.cliente?.telefone||""} onChange={e=>setEditForm({...editForm,cliente:{...editForm.cliente,telefone:e.target.value}})}/>
            </label>
            <label>E-mail
              <input value={editForm.cliente?.email||""} onChange={e=>setEditForm({...editForm,cliente:{...editForm.cliente,email:e.target.value}})}/>
            </label>
            <label>CPF/CNPJ
              <input value={editForm.cliente?.cpf_cnpj||""} onChange={e=>setEditForm({...editForm,cliente:{...editForm.cliente,cpf_cnpj:e.target.value}})}/>
            </label>
            <label>Equipe cadastrada
              <input value={editForm.cliente?.equipe_empresa||""} onChange={e=>setEditForm({...editForm,cliente:{...editForm.cliente,equipe_empresa:e.target.value}})}/>
            </label>
            <label>Vendedor
              <select value={editForm.vendedor_id||""} onChange={e=>setEditForm({...editForm,vendedor_id:e.target.value})}>
                <option value="">Sem vendedor</option>
                {vendedores.map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}
              </select>
            </label>
          </div>
          {selecionada.cliente_whatsapp?<div style={{marginTop:16}}>
            <a className="button-secondary" href={"/whatsapp?wa="+encodeURIComponent(String(selecionada.cliente_whatsapp).replace(/\D/g,""))}>Abrir no What's App</a>
          </div>:null}
          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar alterações"}</button></div>
        </form>:null}

        {abaVenda==="pedido"?<form onSubmit={salvarEdicao}>
          <div className="form-grid">
            <label>Equipe/Empresa
              <input value={editForm.equipe_empresa} onChange={e=>setEditForm({...editForm,equipe_empresa:e.target.value})}/>
            </label>
            <label>Vendedor
              <select value={editForm.vendedor_id} onChange={e=>setEditForm({...editForm,vendedor_id:e.target.value})}>
                <option value="">Sem vendedor</option>
                {vendedores.map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}
              </select>
            </label>
            <label>Status
              <select value={editForm.status} onChange={e=>setEditForm({...editForm,status:e.target.value})}>
                <option value="LAYOUT_APROVACAO">Layout Aprovação</option>
                <option value="PRENSA">Prensa</option>
                <option value="COSTURA">Costura</option>
                <option value="MATERIAL_EM_LOJA">Material em Loja</option>
                <option value="ENTREGUE">Entregue</option>
                <option value="CANCELADA">Cancelada</option>
              </select>
            </label>
            <label>Valor total do pedido
              <input type="number" min="0" step="0.01" value={editForm.valor_total} onChange={e=>setEditForm({...editForm,valor_total:e.target.value})}/>
            </label>
            <label>Entrada acordada (R$)
               <input type="number" min="0.01" step="0.01" placeholder="Valor combinado com o cliente" value={editForm.valor_entrada_acordado??""} onChange={e=>setEditForm({...editForm,valor_entrada_acordado:e.target.value})}/>
             </label>
             <label>Previsão de entrega
              <input type="date" value={editForm.data_prevista_entrega||""} onChange={e=>setEditForm({...editForm,data_prevista_entrega:e.target.value})}/>
            </label>
          </div>

          <div className="detail-grid" style={{marginTop:16}}>
            <div><span>Fechamento</span><strong>{detalheVenda?.venda?.data_fechamento?new Date(detalheVenda.venda.data_fechamento).toLocaleDateString("pt-BR"):"-"}</strong></div>
            <div><span>Valor pago</span><strong>{Number(selecionada.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
            <div><span>Financeiro</span><strong>{selecionada.status_financeiro||"PENDENTE"}</strong></div>
          </div>

          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginTop:18,marginBottom:8}}>
            <h3 style={{margin:0}}>Itens do pedido</h3>
            <button type="button" className="button-secondary" onClick={adicionarItemVenda}>+ Adicionar item</button>
          </div>

          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {(editForm.itens??[]).map((i:any,index:number)=><div key={i.id||index} style={{border:"1px solid #e5e7eb",borderRadius:10,padding:10}}>
              <div style={{display:"grid",gridTemplateColumns:"1.5fr 1.5fr .6fr .8fr .7fr auto",gap:8,alignItems:"end"}}>
                <label>Produto
                  <select value={i.produto_id||""} onChange={e=>alterarItemVenda(index,"produto_id",e.target.value)}>
                    <option value="">Sem produto vinculado</option>
                    {produtos.map(p=><option key={p.id} value={p.id}>{p.codigo} — {p.nome}{p.tamanho?" — "+p.tamanho:""}</option>)}
                  </select>
                </label>
                <label>Descrição
                  <input value={i.descricao||""} onChange={e=>alterarItemVenda(index,"descricao",e.target.value)}/>
                </label>
                <label>Qtd.
                  <input type="number" min="0.001" step="0.001" value={i.quantidade} onChange={e=>alterarItemVenda(index,"quantidade",e.target.value)}/>
                </label>
                <label>Unitário
                  <input type="number" min="0" step="0.01" value={i.valor_unitario} onChange={e=>alterarItemVenda(index,"valor_unitario",e.target.value)}/>
                </label>
                <label>Desconto
                  <input type="number" min="0" step="0.01" value={i.desconto} onChange={e=>alterarItemVenda(index,"desconto",e.target.value)}/>
                </label>
                <button type="button" className="button-secondary danger-link" onClick={()=>removerItemVenda(index)}>Excluir</button>
              </div>
              <small className="muted" style={{display:"block",marginTop:6}}>Subtotal: {subtotalItemVenda(i).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</small>
            </div>)}
            {!(editForm.itens??[]).length?<div className="dashboard-empty">Nenhum item cadastrado.</div>:null}
          </div>

          <label className="wa-command-field" style={{marginTop:16}}>Observações
            <textarea rows={3} value={editForm.observacoes||""} onChange={e=>setEditForm({...editForm,observacoes:e.target.value})}/>
          </label>

          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={()=>fecharPedido()}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Salvar alterações"}</button>
          </div>
        </form>:null}

        {abaVenda==="arquivos"?<div>
          <div style={{marginBottom:18}}>
            <h3>Aprovação do layout</h3>
            {selecionada.data_aprovacao_layout?<p>Layout aprovado em {new Date(selecionada.data_aprovacao_layout).toLocaleString("pt-BR")}.</p>:<>
              <p>A aprovação é manual. O prazo começa quando o pedido entra em produção após a confirmação da entrada negociada.</p>
              <button className="primary" type="button" disabled={salvando||selecionada.status==="CANCELADA"} onClick={aprovarLayout}>{salvando?"Salvando...":"Aprovar layout"}</button>
            </>}
          </div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:18}}>
            <a className="button-secondary" href={"/api/orcamentos/"+selecionada.id+"/pdf"} target="_blank">Abrir PDF do orçamento/pedido</a>
          </div>

          <form onSubmit={anexarArquivo}>
            <h3>Anexar arquivo</h3>
            <div className="form-grid">
              <label>Arquivo
                <input type="file" onChange={e=>setArquivoForm({...arquivoForm,arquivo:e.target.files?.[0]??null})}/>
              </label>
              <label>Categoria
                <select value={arquivoForm.categoria} onChange={e=>setArquivoForm({...arquivoForm,categoria:e.target.value})}>
                  <option value="OUTRO">Outro</option>
                  <option value="LAYOUT">Layout</option>
                  <option value="ARTE">Arte</option>
                  <option value="PLANILHA">Planilha</option>
                  <option value="DOCUMENTO">Documento</option>
                </select>
              </label>
              <label>Observação
                <input value={arquivoForm.observacao} onChange={e=>setArquivoForm({...arquivoForm,observacao:e.target.value})}/>
              </label>
            </div>
            <div className="modal-footer">
              <button className="primary" type="submit" disabled={salvando||!arquivoForm.arquivo}>{salvando?"Anexando...":"Anexar arquivo"}</button>
            </div>
          </form>

          <h3>Arquivos anexados</h3>
          <div className="table-wrap" style={{maxHeight:220,overflow:"auto"}}><table className="data-table"><thead><tr>
            <th>Data</th><th>Categoria</th><th>Arquivo</th><th>Observação</th><th>Enviado por</th>
          </tr></thead><tbody>
            {(detalheVenda?.anexos??[]).map((a:any)=><tr key={a.id}>
              <td>{new Date(a.criado_em).toLocaleString("pt-BR")}</td>
              <td>{a.categoria}</td>
              <td><a href={"/api/processos/"+selecionada.id+"/arquivos/"+a.id} target="_blank">{a.nome_arquivo}</a></td>
              <td>{a.observacao||"-"}</td>
              <td>{a.enviado_por_nome||"-"}</td>
            </tr>)}
            {!(detalheVenda?.anexos??[]).length?<tr><td colSpan={5} className="empty">Nenhum arquivo anexado.</td></tr>:null}
          </tbody></table></div>
        </div>:null}

        {abaVenda==="pagamentos"?<div>
          <div className="detail-grid">
            <div style={{background:"#FFFBEB",border:"1px solid #F59E0B"}}>
              <span style={{color:"#92400E"}}>Valor Pago</span>
              <strong style={{color:"#B45309"}}>{Number(selecionada.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
            </div>
            <div style={{background:"#F0FDF4",border:"1px solid #22C55E"}}>
              <span style={{color:"#166534"}}>Valor Total</span>
              <strong style={{color:"#15803D"}}>{Number(selecionada.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
            </div>
            <div style={{background:"#FEF2F2",border:"1px solid #EF4444"}}>
              <span style={{color:"#991B1B"}}>Pendente</span>
              <strong style={{color:"#B91C1C"}}>{Math.max(0,Number(selecionada.valor_total||0)-Number(selecionada.valor_pago||0)).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
            </div>
            <div><span>Status Financeiro</span><strong>{selecionada.status_financeiro||"PENDENTE"}</strong></div>
          </div>

          <form onSubmit={registrarPagamento}>
            <h3>Registrar Pagamento</h3>
            <div className="form-grid">
              <label>Forma<select value={form.forma} onChange={e=>setForm({...form,forma:e.target.value})}><option value="PIX">PIX</option><option value="CARTAO">Cartão</option></select></label>
              {form.forma==="PIX"?<label>Valor recebido<input required type="number" step="0.01" min="0.01" value={form.valor} onChange={e=>setForm({...form,valor:e.target.value})}/></label>:<label>Parcelas<select value={form.parcelas} onChange={e=>setForm({...form,parcelas:e.target.value})}><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option></select></label>}
              <label>Comprovante (opcional)<input ref={paymentProofRef} type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e=>setForm({...form,comprovante:e.target.files?.[0]??null})}/></label>
            </div>
            <h3>Observação</h3>
            <textarea rows={2} value={form.observacao} onChange={e=>setForm({...form,observacao:e.target.value})}/>
            {erro&&<div className="login-error">{erro}</div>}
            <div className="modal-footer"><button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Registrar Pagamento"}</button></div>
          </form>

          <h3>Histórico de pagamentos</h3>
          <div className="table-wrap" style={{maxHeight:220,overflow:"auto"}}><table className="data-table"><thead><tr>
            <th>Data</th><th>Forma</th><th>Valor</th><th>Parcelas</th><th>Comprovante</th><th>Registrado por</th>
          </tr></thead><tbody>
            {pagamentos.map(p=><tr key={p.id}>
              <td>{new Date(p.criado_em).toLocaleString("pt-BR")}</td>
              <td>{p.forma}</td>
              <td>{Number(p.valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
              <td>{p.parcelas?String(p.parcelas)+"x":"-"}</td>
              <td>{p.comprovante_nome?<a href={"/api/processos/"+selecionada.id+"/pagamentos/"+p.id+"/comprovante"} target="_blank">{p.comprovante_nome}</a>:"-"}</td>
              <td>{p.registrado_por_nome||"-"}</td>
            </tr>)}
            {!pagamentos.length?<tr><td colSpan={6} className="empty">Nenhum pagamento registrado.</td></tr>:null}
          </tbody></table></div>
        </div>:null}
        </>:null}
      </div>
    </div>}

  </main></AppShell>
}

