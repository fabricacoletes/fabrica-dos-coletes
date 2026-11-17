"use client";
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";
import {useEntregaComSaldo} from "@/components/EntregaComSaldo";
import {dataPagamentoHoje,dataPagamentoInput} from "@/lib/payment-date";
import { calcularStatusFinanceiro } from "@/lib/financeiro";
import { calcularTotalItensVenda } from "@/lib/sale-item-total";

import MoneyInput from "@/components/ui/MoneyInput";
import {createPortal} from "react-dom";
import {FORMAS_PAGAMENTO,nomeFormaPagamento} from "@/lib/payment-methods";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { dataCalendario, formatarDataCalendario } from "@/lib/data-calendario";
import AppShell from "@/components/ui/AppShell";
import ResumoComercial from "@/components/ui/ResumoComercial";
import ActionsMenu from "@/components/ui/ActionsMenu";
import { ETAPAS_PEDIDO, pedidoEmConcluidos, etapaPorStatus } from "@/lib/order-stage-names";

type Venda = {
  id:string; numero:number; data_criacao:string|null; data_entrega:string|null; data_fechamento:string|null; data_prevista_entrega:string|null; data_aprovacao_layout:string|null;
  status:string|null; valor_total:string|number; valor_pago:string|number; status_financeiro:string|null;
  forma_pagamento:string|null; parcelas_cartao:number|null; reposicao:boolean; equipe_empresa:string|null;
  valor_entrada_acordado:string|number|null;
  cliente_nome:string|null; cliente_whatsapp:string|null; vendedor_id:string|null; vendedor_nome:string|null; quantidade_pecas:string|number;
  liberacao_financeira_manual:boolean; liberacao_financeira_motivo:string|null; atualizado_em:string;
};
type Vendedor = { id:string; nome:string; ativo:boolean };
type Produto = { id:string; codigo:string; nome:string; preco:string|number|null; tamanho:string|null };

type Pagamento = {
  id:string; versao:string; forma:string; valor:string|number; parcelas:number|null; comprovante_nome:string|null;
  observacao:string|null; criado_em:string; registrado_por_nome:string|null;
};

const statusLabel:Record<string,string>=Object.fromEntries(ETAPAS_PEDIDO.map(e=>[e.status,e.status==="LAYOUT_APROVACAO"?"LAYOUT EM DESENVOL.":e.etiqueta]));
statusLabel.COSTURA="EM PRODUÇÃO";

export default function VendasLista({concluidos=false}:{concluidos?:boolean}){
  const entregaComSaldo=useEntregaComSaldo();
  const [carregado,setCarregado]=useState(false);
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
  const [arquivoForm,setArquivoForm]=useState<any>({arquivo:null,categoria:"OUTRO",observacao:""});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [form,setForm]=useState<any>({forma:"PIX",valor:"",parcelas:"1",observacao:"",data_pagamento:dataPagamentoHoje(),comprovante:null});
  const [editForm,setEditForm]=useState<any>({
    equipe_empresa:"",vendedor_id:"",status:"LAYOUT_APROVACAO",valor_total:"0",observacoes:"",data_prevista_entrega:"",
    cliente:{nome:"",whatsapp:"",telefone:"",email:"",cpf_cnpj:"",equipe_empresa:""},
    itens:[]
  });
  const [entradaNegociada,setEntradaNegociada]=useState("");
  const [entradaEditada,setEntradaEditada]=useState(false);
  const [pagamentoIncerto,setPagamentoIncerto]=useState(false);
  const [recebimentoConferido,setRecebimentoConferido]=useState(false);
  const [solicitacaoPagamento,setSolicitacaoPagamento]=useState("");
  const pagamentoEdicaoRef=useRef<HTMLFormElement>(null);
  const [pagamentoAcao,setPagamentoAcao]=useState<any>(null);
  const [linkProcessoAberto,setLinkProcessoAberto]=useState(false);
  useEffect(()=>{
    if(!pagamentoAcao)return;
    pagamentoEdicaoRef.current?.focus();
    pagamentoEdicaoRef.current?.scrollIntoView({block:"start",behavior:"smooth"});
  },[pagamentoAcao?.solicitacao_id]);

  async function carregar(){
    const [rv,rr,rp]=await Promise.all([
      fetch("/api/vendas?situacao="+(concluidos?"concluidos":"ativas"),{cache:"no-store"}),
      fetch("/api/vendedores",{cache:"no-store"}),
      fetch("/api/produtos",{cache:"no-store"})
    ]);
    const [dv,dr,dp]=await Promise.all([rv.json(),rr.json(),rp.json()]);
    setVendas(dv.vendas??[]);
    setCarregado(true);
    setVendedores((dr.vendedores??[]).filter((v:Vendedor)=>v.ativo!==false));
    setProdutos(dp.produtos??[]);
  }

  useEffect(()=>{carregar()},[]);

  const filtradas=useMemo(()=>{
    const normalizar=(v:unknown)=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
    const q=normalizar(busca.trim());
    return vendas.filter(v=>{
      if(filtroStatus==="ATRASADOS"){
        if(!dataCalendario(v.data_prevista_entrega)||pedidoEmConcluidos(v.status))return false;
        if(new Date(dataCalendario(v.data_prevista_entrega)+"T12:00:00").getTime()>=new Date().setHours(0,0,0,0))return false;
      }else if(filtroStatus && v.status!==filtroStatus)return false;
      if(!q)return true;
      return [v.numero,v.cliente_nome,v.equipe_empresa,v.vendedor_nome,statusLabel[v.status||""],v.status_financeiro]
        .filter(Boolean).some(x=>normalizar(x).includes(q));
    });
  },[vendas,busca,filtroStatus]);

  const [correcaoLayout,setCorrecaoLayout]=useState<Venda|null>(null);
  const [motivoCorrecaoLayout,setMotivoCorrecaoLayout]=useState("");
  const [salvandoCorrecaoLayout,setSalvandoCorrecaoLayout]=useState(false);
  const [erroCorrecaoLayout,setErroCorrecaoLayout]=useState("");
  function abrirCorrecaoLayout(v:Venda){setMotivoCorrecaoLayout("");setErroCorrecaoLayout("");setCorrecaoLayout(v);}
  async function confirmarCorrecaoLayout(e:FormEvent){
    e.preventDefault();if(!correcaoLayout||salvandoCorrecaoLayout)return;
    setSalvandoCorrecaoLayout(true);setErroCorrecaoLayout("");
    try{
      const r=await fetch("/api/vendas/"+correcaoLayout.id+"/corrigir-layout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({numero:correcaoLayout.numero,atualizado_em:correcaoLayout.atualizado_em,motivo:motivoCorrecaoLayout,confirmado:true})});
      const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||"Não foi possível corrigir o pedido.");
      setCorrecaoLayout(null);await carregar();
    }catch(e:any){setErroCorrecaoLayout(e.message||"Não foi possível confirmar a correção. Atualize a lista antes de tentar novamente.");}
    finally{setSalvandoCorrecaoLayout(false);}
  }

  async function excluirPedido(v:Venda){
    const r=await fetch("/api/orcamentos/"+v.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro||"Não foi possível excluir o pedido.");return;}
    await carregar();
  }

  async function alterarStatus(v:Venda,status:string){
    if(status==="LAYOUT_APROVACAO"&&["PRENSA","COSTURA"].includes(v.status||"")){abrirCorrecaoLayout(v);return;}
    const autorizacao=status==="ENTREGUE"&&v.status!=="ENTREGUE"?await entregaComSaldo.solicitar(v.numero,Number(v.valor_total),Number(v.valor_pago)):{};
    if(autorizacao===null)return;
    const payload:any={status,...autorizacao};

    const r=await fetch("/api/processos/"+v.id+"/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){alert(d.erro??"Não foi possível alterar o status.");await carregar();return}
    await carregar();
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

  async function abrirEdicao(v:Venda){
    setPagamentoAcao(null);
    setPagamentoIncerto(false);
    setRecebimentoConferido(false);
    setSolicitacaoPagamento(crypto.randomUUID());
    setEntradaNegociada("");
    setEntradaEditada(false);
    setSelecionada(v);
    setDetalheVenda(null);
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

    const r=await fetch("/api/vendas/"+v.id,{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      setErro(d.erro??"Não foi possível carregar os dados completos do pedido.");
      return;
    }
    setDetalheVenda(d);
    setPagamentos(d.pagamentos??[]);
    if(d.venda){
      setEntradaNegociada(d.venda.valor_entrada_acordado == null ? "" : String(d.venda.valor_entrada_acordado));
      setEntradaEditada(false);
      setSelecionada((atual:any)=>({...atual,...d.venda}));
      setEditForm({
        equipe_empresa:d.venda.equipe_empresa||"",
        vendedor_id:d.venda.vendedor_id||"",
        status:d.venda.status||"LAYOUT_APROVACAO",
        valor_total:String(d.venda.valor_total??0),
      desconto_tipo:d.venda.desconto_tipo||"VALOR",desconto_valor:String(d.venda.desconto_valor??d.venda.desconto_total??0),
        observacoes:d.venda.observacoes||"",
        data_prevista_entrega:d.venda.data_prevista_entrega?String(d.venda.data_prevista_entrega).slice(0,10):"",
        cliente:{
          nome:d.venda.cliente_nome||"",
          whatsapp:d.venda.cliente_whatsapp||"",
          telefone:d.venda.cliente_telefone||"",
          email:d.venda.cliente_email||"",
          cpf_cnpj:d.venda.cliente_cpf_cnpj||"",
          equipe_empresa:d.venda.cliente_equipe||d.venda.equipe_empresa||""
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
    setForm({forma:"PIX",valor:String(Math.max(0,total-pago)||""),parcelas:"1",observacao:"",data_pagamento:dataPagamentoHoje(),comprovante:null});
  }

  useEffect(()=>{
    if(linkProcessoAberto||!carregado)return;
    const processoId=new URLSearchParams(window.location.search).get("processo");
    if(!processoId){setLinkProcessoAberto(true);return}
    const alvo=vendas.find(v=>v.id===processoId);
    setLinkProcessoAberto(true);
    if(!alvo){
      fetch("/api/vendas/"+processoId,{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{
        if(d?.venda && pedidoEmConcluidos(d.venda.status)!==concluidos)window.location.replace((pedidoEmConcluidos(d.venda.status)?"/concluidos":"/vendas")+"?processo="+encodeURIComponent(processoId));
      }).catch(()=>{});
    }
    if(alvo){
      abrirEdicao(alvo);
      window.history.replaceState({}, "", concluidos?"/concluidos":"/vendas");
    }
  },[vendas,linkProcessoAberto,carregado,concluidos]);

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

  async function removerItemVenda(index:number){
    if(!await confirmarExclusao("Excluir este item do pedido? A alteração será aplicada ao salvar."))return;
    setEditForm((f:any)=>({...f,itens:(f.itens||[]).filter((_:any,i:number)=>i!==index)}));
  }

  function subtotalItemVenda(i:any){
    return Math.max(0,Number(i.quantidade||0)*Number(i.valor_unitario||0)-Number(i.desconto||0));
  }

  const calculoPedido=useMemo(()=>{
    if(!detalheVenda?.venda)return null;
    try{return {...calcularTotalItensVenda(editForm.itens??[],{...detalheVenda.venda,desconto_tipo:editForm.desconto_tipo||"VALOR",desconto_valor:editForm.desconto_valor??0}),erro:""};}
    catch(error:any){return {total:0,erro:error.message};}
  },[editForm.itens,editForm.desconto_tipo,editForm.desconto_valor,detalheVenda]);

  const statusFinanceiroEdicao=calcularStatusFinanceiro(Number(calculoPedido?.total??selecionada?.valor_total??0),Number(selecionada?.valor_pago??0));

  async function salvarEdicao(e:FormEvent){
    e.preventDefault();
    if(!selecionada || !detalheVenda?.venda || detalheVenda.venda.id!==selecionada.id)return;
    if(calculoPedido?.erro){setErro(calculoPedido.erro);return;}
    const autorizacao=editForm.status==="ENTREGUE"&&selecionada.status!=="ENTREGUE"?await entregaComSaldo.solicitar(selecionada.numero,Number(calculoPedido?.total??editForm.valor_total),Number(selecionada.valor_pago)):{};
    if(autorizacao===null)return;
    const payload:any={...editForm,...autorizacao,valor_total:calculoPedido?.total??editForm.valor_total,...(entradaEditada?{valor_entrada_acordado:entradaNegociada}:{})};
    const normalizarItens=(itens:any[])=>itens.map((i:any)=>({
      produto_id:i.produto_id||"",descricao:i.descricao||"",
      quantidade:Number(i.quantidade),valor_unitario:Number(i.valor_unitario),desconto:Number(i.desconto||0)
    }));
    if(JSON.stringify(normalizarItens(editForm.itens??[]))===JSON.stringify(normalizarItens(detalheVenda.itens??[]))){
      delete payload.itens;
    }
    if((editForm.desconto_tipo||"VALOR")===(detalheVenda.venda.desconto_tipo||"VALOR")&&Number(editForm.desconto_valor??0)===Number(detalheVenda.venda.desconto_valor??detalheVenda.venda.desconto_total??0)){
      delete payload.desconto_tipo;delete payload.desconto_valor;
    }
    delete payload.cliente;
    if(abaVenda==="cliente")payload.cliente=editForm.cliente;
    setSalvando(true);setErro("");
    try{
    const r=await fetch("/api/vendas/"+selecionada.id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(payload)
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível editar a venda.");setSalvando(false);return}
    setSalvando(false);
    if(pedidoEmConcluidos(editForm.status)!==concluidos){setModal(null);await carregar();return;}
    const detalhe=await fetch("/api/vendas/"+selecionada.id,{cache:"no-store"});
    const atualizado=await detalhe.json().catch(()=>({}));
    if(detalhe.ok){
      setDetalheVenda(atualizado);
      setPagamentos(atualizado.pagamentos??[]);
      if(atualizado.venda){
        setEntradaNegociada(atualizado.venda.valor_entrada_acordado == null ? "" : String(atualizado.venda.valor_entrada_acordado));
        setEntradaEditada(false);
        setSelecionada((atual:any)=>({...atual,...atualizado.venda}));
        setEditForm({
          equipe_empresa:atualizado.venda.equipe_empresa||"",
          vendedor_id:atualizado.venda.vendedor_id||"",
          status:atualizado.venda.status||"LAYOUT_APROVACAO",
          valor_total:String(atualizado.venda.valor_total??0),
          desconto_tipo:atualizado.venda.desconto_tipo||"VALOR",desconto_valor:String(atualizado.venda.desconto_valor??atualizado.venda.desconto_total??0),
          observacoes:atualizado.venda.observacoes||"",
          data_prevista_entrega:atualizado.venda.data_prevista_entrega?String(atualizado.venda.data_prevista_entrega).slice(0,10):"",
          cliente:{
            nome:atualizado.venda.cliente_nome||"",
            whatsapp:atualizado.venda.cliente_whatsapp||"",
            telefone:atualizado.venda.cliente_telefone||"",
            email:atualizado.venda.cliente_email||"",
            cpf_cnpj:atualizado.venda.cliente_cpf_cnpj||"",
            equipe_empresa:atualizado.venda.cliente_equipe||atualizado.venda.equipe_empresa||""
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
    await carregar();
    }catch{setErro("Não foi possível confirmar o salvamento. Reabra o pedido para conferir as alterações antes de tentar novamente.");}
    finally{setSalvando(false);}
  }

  function abrirAcaoPagamento(p:Pagamento,acao:"EDITAR"|"EXCLUIR"){
    setErro("");
    setPagamentoAcao({...p,acao,data_pagamento:dataPagamentoInput(p.criado_em),valor:String(p.valor),parcelas:String(p.parcelas||1),observacao:p.observacao||"",motivo:"",comprovante:null,conferido:false,incerto:false,solicitacao_id:crypto.randomUUID()});
  }

  function cancelarAcaoPagamento(){
    if(salvando)return;
    setPagamentoAcao(null);setErro("");
    if(selecionada)void atualizarPagamentos(selecionada.id).catch(()=>setErro("Não foi possível atualizar o histórico. Reabra o pedido."));
  }

  async function atualizarPagamentos(processoId:string){
    const r=await fetch("/api/processos/"+processoId+"/pagamentos",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok||!d.processo||!Array.isArray(d.pagamentos))throw new Error(d.erro||"Não foi possível atualizar o histórico.");
    setPagamentos(d.pagamentos);
    setSelecionada(atual=>atual?.id===processoId?{...atual,valor_pago:d.processo.valor_pago,status_financeiro:d.processo.status_financeiro,forma_pagamento:d.processo.forma_pagamento,parcelas_cartao:d.processo.parcelas_cartao}:atual);
    setDetalheVenda((atual:any)=>atual?.venda?.id===processoId?{...atual,venda:{...atual.venda,...d.processo},pagamentos:d.pagamentos}:atual);
    setForm((atual:any)=>({...atual,valor:String(d.processo.saldo||""),comprovante:null}));
    setRecebimentoConferido(false);
    setSolicitacaoPagamento(crypto.randomUUID());
    await carregar();
  }

  async function alterarPagamento(e:FormEvent){
    e.preventDefault();
    if(!selecionada||!pagamentoAcao||salvando||!pagamentoAcao.conferido)return;
    const acao=pagamentoAcao,processoId=selecionada.id;
    const payload={solicitacao_id:acao.solicitacao_id,versao:acao.versao,conferido:acao.conferido,motivo:acao.motivo,forma:acao.forma,valor:acao.valor,parcelas:acao.parcelas,observacao:acao.observacao,data_pagamento:acao.data_pagamento};
    setSalvando(true);setErro("");
    try{
      const anexo=acao.acao==="EDITAR"&&acao.comprovante;
      const multipart=new FormData();
      multipart.set("dados",JSON.stringify(payload));
      if(anexo)multipart.set("comprovante",anexo);
      const r=await fetch("/api/processos/"+processoId+"/pagamentos/"+acao.id,{method:acao.acao==="EDITAR"?"PATCH":"DELETE",...(anexo?{body:multipart}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)})});
      const d=await r.json().catch(()=>({}));
      if(!r.ok){
        setErro(d.erro||"Não foi possível alterar o pagamento.");
        if(d.resultado_incerto)setPagamentoAcao((atual:any)=>atual?{...atual,incerto:true}:atual);
        return;
      }
      if(!d.ok)throw new Error("Resposta sem confirmação.");
      await atualizarPagamentos(processoId);
      setPagamentoAcao(null);
    }catch{
      setPagamentoAcao((atual:any)=>atual?{...atual,incerto:true}:atual);
      setErro("Não foi possível confirmar o resultado. Clique em Consultar resultado para conferir a mesma solicitação, ou cancele e reabra o histórico.");
    }finally{setSalvando(false);}
  }

  async function registrarPagamento(e:FormEvent){
    e.preventDefault();
    if(!selecionada||salvando||pagamentoIncerto||!recebimentoConferido)return;
    setSalvando(true);setErro("");

    const fd=new FormData();
    fd.set("solicitacao_id",solicitacaoPagamento||crypto.randomUUID());
    fd.set("forma",form.forma);
    fd.set("data_pagamento",form.data_pagamento);
    fd.set("recebimento_conferido",recebimentoConferido?"true":"false");
    fd.set("valor",form.valor);
    fd.set("parcelas",form.parcelas);
    fd.set("observacao",form.observacao);
    if(form.comprovante)fd.set("comprovante",form.comprovante);

    let r:Response;
    try { r=await fetch("/api/processos/"+selecionada.id+"/pagamentos" ,{method:"POST",body:fd});
    } catch {
      setPagamentoIncerto(true);
      setErro("Não foi possível confirmar se o pagamento foi registrado. Feche o pedido, confira o histórico e não repita o lançamento antes da conferência.");
      setSalvando(false);
      return;
    }
    const d=await r.json().catch(()=>({}));
    if(!r.ok){if(d.resultado_incerto)setPagamentoIncerto(true);setErro(d.erro??"Não foi possível registrar o pagamento.");setSalvando(false);return}

    try {
      const detail=await fetch("/api/processos/"+selecionada.id+"/pagamentos",{cache:"no-store"});
      if(!detail.ok)throw new Error("Não foi possível atualizar o histórico de pagamentos.");
      const dd=await detail.json();
      if(!dd.processo||!Array.isArray(dd.pagamentos))throw new Error("Histórico de pagamentos incompleto.");
      setPagamentos(dd.pagamentos);
      setSelecionada((atual)=>atual?{
        ...atual,
        valor_pago:dd.processo.valor_pago ?? atual.valor_pago,
        status_financeiro:dd.processo.status_financeiro ?? atual.status_financeiro,
      }:atual);
      setForm((atual:any)=>({...atual,valor:String(dd.processo.saldo??""),comprovante:null,observacao:""}));
      setSolicitacaoPagamento(crypto.randomUUID());
      setRecebimentoConferido(false);
      await carregar();
    } catch {
      setPagamentoIncerto(true);
      setErro("O registro pode ter sido concluído, mas não foi possível conferir o histórico. Feche o pedido e consulte os pagamentos antes de tentar novo lançamento.");
    } finally {
      setSalvando(false);
    }
  }

  async function anexarArquivo(e:FormEvent){
    e.preventDefault();
    if(!selecionada||!arquivoForm.arquivo)return;
    setSalvando(true);setErro("");
    const fd=new FormData();
    fd.set("arquivo",arquivoForm.arquivo);
    fd.set("categoria",arquivoForm.categoria);
    fd.set("observacao",arquivoForm.observacao);
    const r=await fetch("/api/processos/"+selecionada.id+"/arquivos",{method:"POST",body:fd});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      setErro(d.erro??"Não foi possível anexar o arquivo.");
      setSalvando(false);
      return;
    }
    const detail=await fetch("/api/vendas/"+selecionada.id,{cache:"no-store"});
    const dd=await detail.json().catch(()=>({}));
    if(detail.ok)setDetalheVenda(dd);
    setArquivoForm({arquivo:null,categoria:"OUTRO",observacao:""});
    setSalvando(false);
  }

  function badgeFinanceiro(status:string|null){
    const s=status||"PENDENTE";
    return <span className={s==="PAGO"?"badge ok":s==="PARCIAL"?"badge partial":"badge off"}>{s==="PAGO"?"Pago":s==="PARCIAL"?"Parcial":"Pendente"}</span>;
  }

  function atraso(v:Venda){
    if(!dataCalendario(v.data_prevista_entrega)||pedidoEmConcluidos(v.status))return false;
    return new Date(dataCalendario(v.data_prevista_entrega)+"T12:00:00").getTime()<new Date().setHours(0,0,0,0);
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div><h1>{concluidos?"Concluídos":"Vendas"}</h1><p className="muted">{concluidos?"Pedidos na loja para retirada, entregues ou cancelados.":"Pedidos aprovados, pagamentos e andamento da produção."}</p></div>
      <a className="primary" href="/orcamentos" data-ui-action="neutral">Ver Orçamentos</a>
    </div>

    {erro&&!modal?<div className="login-error" role="alert">{erro}</div>:null}
    <ResumoComercial className={"summary-strip "+(concluidos?"concluidos-indicadores":"vendas-indicadores")}>
      {concluidos?<>
        <div><span>Número de pedidos</span><strong>{vendas.length}</strong></div>
        <div><span>Na loja para retirada</span><strong>{vendas.filter(v=>v.status==="MATERIAL_EM_LOJA").length}</strong></div>
        <div><span>Material entregue</span><strong>{vendas.filter(v=>v.status==="ENTREGUE").length}</strong></div>
        <div><span>Valor pago</span><strong>{vendas.reduce((s,v)=>s+(v.status==="CANCELADA"?0:Number(v.valor_pago||0)),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
        <div><span>Valor aberto</span><strong>{vendas.reduce((s,v)=>s+(v.status==="CANCELADA"?0:Math.max(0,Number(v.valor_total||0)-Number(v.valor_pago||0))),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
        <div><span>Valor total</span><strong>{vendas.reduce((s,v)=>s+(v.status==="CANCELADA"?0:Number(v.valor_total||0)),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      </>:<>
        <div><span>Número de vendas</span><strong>{vendas.length}</strong></div>
        <div style={{borderLeftColor:etapaPorStatus("PRENSA")!.cor}}><span>Em produção</span><strong>{vendas.filter(v=>["PRENSA","COSTURA"].includes(v.status||"")).length}</strong></div>
        <div style={{borderLeftColor:etapaPorStatus("LAYOUT_APROVACAO")!.cor}}><span>Layout em desen.</span><strong>{vendas.filter(v=>v.status==="LAYOUT_APROVACAO").length}</strong></div>
        <div><span>Valor pago</span><strong>{vendas.reduce((s,v)=>s+Number(v.valor_pago||0),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
        <div><span>Valor aberto</span><strong>{vendas.reduce((s,v)=>s+(v.status==="CANCELADA"?0:Math.max(0,Number(v.valor_total||0)-Number(v.valor_pago||0))),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
        <div><span>Valor total</span><strong>{vendas.reduce((s,v)=>s+(v.status==="CANCELADA"?0:Number(v.valor_total||0)),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
      </>}
    </ResumoComercial>

    <div className="toolbar">
      <input className="search" placeholder="Buscar por número, cliente, equipe ou vendedor..." value={busca} onChange={e=>setBusca(e.target.value)}/>
      <select value={filtroStatus} onChange={e=>setFiltroStatus(e.target.value)} aria-label="Filtrar vendas por status">
        <option value="">Todos os status</option>
        {!concluidos&&<option value="DIGITACAO">DIGITAÇÃO</option>}
        {!concluidos&&<option value="LAYOUT_APROVACAO">LAYOUT EM DESENVOL.</option>}
        {!concluidos&&<option value="PRENSA">EM PRODUÇÃO</option>}
        {concluidos&&<option value="MATERIAL_EM_LOJA">NA LOJA PARA RETIRADA</option>}
        {concluidos&&<option value="ENTREGUE">MATERIAL ENTREGUE</option>}
        <option value="CANCELADA">CANCELADO</option>
        {!concluidos&&<option value="ATRASADOS">Atrasados</option>}
      </select>
      <button type="button" className="button-secondary filter-clear" onClick={()=>{setBusca("");setFiltroStatus("")}} data-ui-action="neutral">Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())} data-ui-action="neutral">Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Equipe/Empresa</th><th>Nº</th><th>Cliente</th>
      <th>Vendedor</th><th>Contato</th><th>Data</th><th>Status</th><th>Peças</th>{concluidos?<th>Entrega</th>:null}<th>Financeiro</th><th>Pago</th><th>Aberto</th><th>Total</th><th>Ações</th>
    </tr></thead><tbody>
      {filtradas.map(v=><tr key={v.id}>
        <td data-label="Equipe/Empresa"><strong>{v.equipe_empresa||"-"}</strong></td>
        <td data-label="Nº"><strong>#{v.numero}</strong>{atraso(v)?<div><span className="badge danger">Atrasado</span></div>:null}</td>
        <td data-label="Cliente"><strong>{v.cliente_nome||"-"}</strong></td>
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
            className="bp-whatsapp-circle" data-ui-action="neutral" data-ui-icon="true"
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
        <td data-label="Data">{v.data_criacao?new Date(v.data_criacao).toLocaleDateString("pt-BR"):"-"}</td>
        <td data-label="Status">
          <select value={v.status||"LAYOUT_APROVACAO"} onChange={e=>alterarStatus(v,e.target.value)}>
            {!concluidos&&<option value="DIGITACAO">DIGITAÇÃO</option>}
            {!concluidos&&<option value="LAYOUT_APROVACAO">LAYOUT EM DESENVOL.</option>}
            {!concluidos&&<option value="PRENSA">EM PRODUÇÃO</option>}
            <option value="MATERIAL_EM_LOJA">NA LOJA PARA RETIRADA</option>
            <option value="ENTREGUE">MATERIAL ENTREGUE</option>
            <option value="CANCELADA">CANCELADO</option>
          </select>
        </td>
        <td data-label="Peças">{Number(v.quantidade_pecas||0).toLocaleString("pt-BR")}</td>
        {concluidos?<td data-label="Entrega">{formatarDataCalendario(v.data_entrega)??"Não registrada"}</td>:null}
        <td data-label="Financeiro">{badgeFinanceiro(v.status_financeiro)}</td>
        <td data-label="Pago">{Number(v.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td data-label="Aberto">{Math.max(0,Math.round((Number(v.valor_total||0)-Number(v.valor_pago||0))*100)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td data-label="Total">{Number(v.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td className="actions" data-label="Ações">
          <ActionsMenu items={[
            {label:"Editar",icon:"edit",tone:"primary",onClick:()=>abrirEdicao(v)},
            {label:"Ver PDF",icon:"view",onClick:()=>window.open("/api/orcamentos/"+v.id+"/pdf","_blank","noopener,noreferrer")},
            {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Excluir pedido",confirmMessage:"Excluir o pedido #"+v.numero+" de "+(v.cliente_nome||"cliente")+" da listagem? Os pagamentos e o histórico serão preservados.",onClick:()=>excluirPedido(v)}
          ]}/>
        </td>
      </tr>)}
      {!filtradas.length&&<tr><td colSpan={concluidos?14:13} className="empty">Nenhuma venda encontrada.</td></tr>}
    </tbody></table></div>

    {correcaoLayout?<div className="modal-backdrop" style={{zIndex:1200}}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="corrigir-layout-titulo" style={{maxWidth:540}}>
        <h2 id="corrigir-layout-titulo">Corrigir produção indevida</h2>
        <p>Devolver o pedido <strong>#{correcaoLayout.numero} — {correcaoLayout.equipe_empresa||correcaoLayout.cliente_nome}</strong> para <strong>Layout em desenvolvimento</strong>?</p>
        <p>O início e o prazo de produção serão retirados do pedido. O compromisso de layout e a etiqueta do WhatsApp serão ajustados. A correção ficará registrada no histórico.</p>
        <form onSubmit={confirmarCorrecaoLayout}>
          <label>Motivo da correção<textarea autoFocus required minLength={10} maxLength={1000} disabled={salvandoCorrecaoLayout} value={motivoCorrecaoLayout} onChange={e=>setMotivoCorrecaoLayout(e.target.value)}/></label>
          {erroCorrecaoLayout?<p role="alert" className="login-error">{erroCorrecaoLayout}</p>:null}
          <div className="modal-footer">
            <button type="button" className="button-secondary" disabled={salvandoCorrecaoLayout} onClick={()=>setCorrecaoLayout(null)} data-ui-action="neutral">Cancelar</button>
            <button type="submit" className="primary" disabled={salvandoCorrecaoLayout||motivoCorrecaoLayout.trim().length<10} data-ui-action="neutral">{salvandoCorrecaoLayout?"Corrigindo...":"Voltar para layout"}</button>
          </div>
        </form>
      </div>
    </div>:null}

    {modal==="editar"&&selecionada&&<div className="modal-backdrop" onMouseDown={()=>{if(!salvando)setModal(null)}}>
      <div className="modal large" aria-hidden={Boolean(pagamentoAcao)} onMouseDown={e=>e.stopPropagation()} style={{maxWidth:1180,maxHeight:"94vh",overflow:"auto"}}>
        <div className="modal-head">
          <div>
            <h2>Pedido #{selecionada.numero}</h2>
            <p className="muted" style={{margin:0}}>{selecionada.cliente_nome||"Cliente"} · {selecionada.equipe_empresa||"Sem equipe"}</p>
          </div>
          <button disabled={salvando} onClick={()=>setModal(null)} aria-label="Fechar" data-ui-icon="true" data-ui-action="neutral">✕</button>
        </div>

        <div style={{display:"flex",gap:24,borderBottom:"1px solid #e5e7eb",marginBottom:18,padding:"0 4px"}}>
          {[
            ["cliente","Cliente"],
            ["pedido","Pedido"],
            ["arquivos","Arquivos"],
            ["pagamentos","Pagamentos"]
          ].map(([id,label])=><button
            key={id}
            type="button"
            disabled={salvando}
            onClick={()=>setAbaVenda(id as any)}
            style={{
              border:0,borderBottom:abaVenda===id?"3px solid #55d632":"3px solid transparent",
              background:"transparent",padding:"10px 4px",fontWeight:abaVenda===id?800:600,
              color:abaVenda===id?"#111827":"#64748b",borderRadius:0,cursor:"pointer"
            }}
           data-ui-action="neutral">{label}</button>)}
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

          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer"><button className="primary" type="submit" disabled={salvando} title={"Salvar alterações"} data-ui-action="neutral">{salvando?"Salvando...":"Salvar"}</button></div>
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
                {!concluidos&&<option value="DIGITACAO">DIGITAÇÃO</option>}
                {!concluidos&&<option value="LAYOUT_APROVACAO">LAYOUT EM DESENVOL.</option>}
                {!concluidos&&<option value="PRENSA">EM PRODUÇÃO</option>}
                <option value="MATERIAL_EM_LOJA">NA LOJA PARA RETIRADA</option>
                <option value="ENTREGUE">MATERIAL ENTREGUE</option>
                <option value="CANCELADA">CANCELADO</option>
              </select>
            </label>
            <label>Valor total do pedido
              <MoneyInput readOnly value={calculoPedido?.total??editForm.valor_total}/><small className="muted">Calculado pelos itens e descontos do pedido.</small>
            </label>
            <label>Entrada negociada (R$)
              <MoneyInput placeholder="R$ — padrão: 60%" value={entradaNegociada} disabled={!["DIGITACAO","LAYOUT_APROVACAO"].includes(editForm.status)} onValueChange={valor=>{setEntradaNegociada(valor);setEntradaEditada(true)}}/>
            </label>
            <label>Previsão de entrega
              <input type="date" value={editForm.data_prevista_entrega||""} onChange={e=>setEditForm({...editForm,data_prevista_entrega:e.target.value})}/>
            </label>
          </div>

          <div className="detail-grid pedido-resumo-compacto" style={{marginTop:16}}>
            <div className="resumo-azul"><span>Fechamento</span><strong>{detalheVenda?.venda?.data_fechamento?new Date(detalheVenda.venda.data_fechamento).toLocaleDateString("pt-BR"):"-"}</strong></div>
            <div className="resumo-verde"><span>Valor pago</span><strong>{Number(selecionada.valor_pago||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
            <div className={statusFinanceiroEdicao==="PAGO"?"resumo-verde":statusFinanceiroEdicao==="PARCIAL"?"resumo-amarelo":"resumo-vermelho"}><span>Financeiro</span><strong>{statusFinanceiroEdicao||"PENDENTE"}</strong></div>
            <div className={Number(calculoPedido?.total??selecionada.valor_total)>Number(selecionada.valor_pago||0)?"resumo-vermelho":"resumo-verde"}><span>Valor em aberto</span><strong>{Math.max(0,Number(calculoPedido?.total??selecionada.valor_total)-Number(selecionada.valor_pago||0)).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>
          </div>

          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginTop:18,marginBottom:8}}>
            <h3 style={{margin:0}}>Itens do pedido</h3>
            <button type="button" className="button-secondary" onClick={adicionarItemVenda} data-ui-action="add">+ Adicionar item</button>
          </div>

          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {(editForm.itens??[]).map((i:any,index:number)=><div key={i.id||index} style={{border:"1px solid #e5e7eb",borderRadius:10,padding:10}}>
              <div className="venda-itens-grid">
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
                  <MoneyInput value={i.valor_unitario} onValueChange={valor=>alterarItemVenda(index,"valor_unitario",valor)}/>
                </label>
                <label>Desconto
                  <MoneyInput value={i.desconto} onValueChange={valor=>alterarItemVenda(index,"desconto",valor)}/>
                </label>
                <button type="button" className="button-secondary danger-link" onClick={()=>removerItemVenda(index)} data-ui-action="delete">Excluir</button>
              </div>
              <small className="muted" style={{display:"block",marginTop:6}}>Subtotal: {subtotalItemVenda(i).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</small>
            </div>)}
            {!(editForm.itens??[]).length?<div className="dashboard-empty">Nenhum item cadastrado.</div>:null}
          </div>

          <div className="form-grid" style={{marginTop:16}}>
            <label>Tipo de desconto<select value={editForm.desconto_tipo||"VALOR"} onChange={e=>setEditForm({...editForm,desconto_tipo:e.target.value})}><option value="VALOR">Valor em reais (R$)</option><option value="PERCENTUAL">Percentual (%)</option></select></label>
            <label>{editForm.desconto_tipo==="PERCENTUAL"?"Desconto geral (%)":"Desconto geral (R$)"}{editForm.desconto_tipo==="PERCENTUAL"?<input type="number" min="0" max="100" step="0.01" value={editForm.desconto_valor??"0"} onChange={e=>setEditForm({...editForm,desconto_valor:e.target.value})}/>:<MoneyInput value={editForm.desconto_valor??"0"} onValueChange={valor=>setEditForm({...editForm,desconto_valor:valor})}/>}</label>
          </div>
          {calculoPedido?.erro?<p role="alert" className="login-error">{calculoPedido.erro}</p>:calculoPedido&&"subtotal" in calculoPedido?<div className="pedido-totais">
            <p>Subtotal: {calculoPedido.subtotal.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
            <p>Desconto: {calculoPedido.desconto.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
            <strong>Total: {calculoPedido.total.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
          </div>:null}
          <label className="wa-command-field" style={{marginTop:16}}>Observações para produção
            <textarea rows={3} value={editForm.observacoes||""} onChange={e=>setEditForm({...editForm,observacoes:e.target.value})}/>
          </label>

          {erro&&<div className="login-error">{erro}</div>}
          <div className="modal-footer">
            <button type="button" onClick={()=>setModal(null)} data-ui-action="neutral">Cancelar</button>
            <button className="primary" type="submit" disabled={salvando} title={"Salvar alterações"} data-ui-action="neutral">{salvando?"Salvando...":"Salvar"}</button>
          </div>
        </form>:null}

        {abaVenda==="arquivos"?<div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:18}}>
            <a className="button-secondary" style={{width:110}} href={"/api/orcamentos/"+selecionada.id+"/pdf"} target="_blank" rel="noopener noreferrer" data-ui-action="neutral">Ver PDF</a>
            <a className="button-secondary" style={{width:110}} href={"/api/orcamentos/"+selecionada.id+"/pdf?download=1"} data-ui-action="neutral">Baixar PDF</a>
          </div>

          {erro&&<div className="login-error" role="alert">{erro}</div>}

          <form onSubmit={anexarArquivo}>
            <h3>Anexar arquivo</h3>
            <div className="form-grid">
              <label>Arquivo
                <input type="file" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.doc,.docx" onChange={e=>setArquivoForm({...arquivoForm,arquivo:e.target.files?.[0]??null})}/>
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
              <button className="primary" type="submit" disabled={salvando||!arquivoForm.arquivo} data-ui-action="neutral">{salvando?"Anexando...":"Anexar arquivo"}</button>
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

        {abaVenda==="pagamentos"?<div className="venda-pagamentos">
          <div className="detail-grid venda-pagamentos-resumo">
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
            <div className={"status-financeiro-card "+(selecionada.status_financeiro==="PAGO"?"resumo-verde":selecionada.status_financeiro==="PARCIAL"?"resumo-amarelo":"resumo-vermelho")}><span>Status Financeiro</span><strong>{selecionada.status_financeiro||"PENDENTE"}</strong></div>
          </div>

          <form key="registrar" className="venda-pagamento-form" onSubmit={registrarPagamento}>
            <h3>Registrar pagamento</h3>
            <label>Data do pagamento<input required type="date" max={dataPagamentoHoje()} value={form.data_pagamento} onChange={e=>setForm({...form,data_pagamento:e.target.value})}/></label>
            <div className="form-grid">
              <label>Forma<select value={form.forma} onChange={e=>setForm({...form,forma:e.target.value})}>{FORMAS_PAGAMENTO.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}</select></label>
              <label>Valor recebido e conferido<MoneyInput required value={form.valor} onValueChange={valor=>setForm({...form,valor})}/></label>{form.forma==="CARTAO"&&<label>Parcelas<select value={form.parcelas} onChange={e=>setForm({...form,parcelas:e.target.value})}><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option></select></label>}
              <label>Comprovante (opcional)<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e=>setForm({...form,comprovante:e.target.files?.[0]??null})}/></label>
            </div>
            <label><input type="checkbox" checked={recebimentoConferido} onChange={e=>setRecebimentoConferido(e.target.checked)}/> Confirmo que conferi pessoalmente o recebimento fora do sistema.</label>
            <label className="venda-pagamento-observacao">Observação<textarea rows={2} value={form.observacao} onChange={e=>setForm({...form,observacao:e.target.value})}/></label>
            {erro&&<div className="login-error">{erro}</div>}
            <div className="modal-footer"><button className="primary" type="submit" disabled={salvando||pagamentoIncerto||!recebimentoConferido} title={"Conferir histórico antes de novo lançamento"} data-ui-action="neutral">{pagamentoIncerto?"Confira o histórico":salvando?"Salvando...":"Registrar Pagamento"}</button></div>
          </form>


          <h3>Histórico de pagamentos</h3>
          <div className="venda-pagamentos-lista">
            {pagamentos.map(p=><article className="venda-pagamento-card" key={p.id}>
              <div className="venda-pagamento-card-topo"><div><strong>{Number(p.valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong><span>{nomeFormaPagamento(p.forma)}{p.forma==="CARTAO"&&p.parcelas?" · "+p.parcelas+"x":""}</span></div>
                <div className="venda-pagamento-acoes"><button type="button" className="button-secondary" disabled={salvando||Boolean(pagamentoAcao)} onClick={()=>abrirAcaoPagamento(p,"EDITAR")} data-ui-action="neutral">Editar</button><button type="button" className="button-secondary danger-link" disabled={salvando||Boolean(pagamentoAcao)} onClick={()=>abrirAcaoPagamento(p,"EXCLUIR")} data-ui-action="delete">Excluir</button></div>
              </div>
              <div className="venda-pagamento-dados"><span>{new Date(p.criado_em).toLocaleString("pt-BR")}</span><span>Registrado por {p.registrado_por_nome||"-"}</span></div>
              {p.observacao?<p>{p.observacao}</p>:null}
              {p.comprovante_nome?<a className="venda-pagamento-comprovante" href={"/api/processos/"+selecionada.id+"/pagamentos/"+p.id+"/comprovante"} target="_blank" rel="noopener noreferrer" title={p.comprovante_nome}>Ver comprovante · {p.comprovante_nome}</a>:null}
            </article>)}
            {!pagamentos.length?<div className="dashboard-empty">Nenhum pagamento registrado.</div>:null}
          </div>
        </div>:null}
      </div>
    </div>}

    {modal==="editar"&&selecionada&&pagamentoAcao&&createPortal(
      <div className="modal-backdrop bs-page pagamento-edicao-backdrop" onMouseDown={cancelarAcaoPagamento}>
        <div className="modal pagamento-edicao-modal" role="dialog" aria-modal="true" aria-labelledby="pagamento-edicao-titulo" onMouseDown={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();cancelarAcaoPagamento();}}}>
          <button type="button" className="pagamento-edicao-fechar" aria-label="Fechar edição do pagamento" disabled={salvando} onClick={cancelarAcaoPagamento} data-ui-icon="true" data-ui-action="neutral">✕</button>
          <form key="editar-pagamento" ref={pagamentoEdicaoRef} tabIndex={-1} className="venda-pagamento-form pagamento-edicao-ativa" onSubmit={alterarPagamento}>
            <h3 id="pagamento-edicao-titulo">{pagamentoAcao.acao==="EDITAR"?"Editar pagamento":"Excluir pagamento"}</h3>
            <p className="muted">{pagamentoAcao.acao==="EDITAR"?"Você pode corrigir a data do pagamento e anexar ou substituir o comprovante. O saldo e a agenda da reposição serão atualizados.":"O lançamento será removido e o saldo do pedido será recalculado. Isso não estorna dinheiro no banco."}</p>
            {pagamentoAcao.acao==="EDITAR"?<div className="form-grid">
              <label>Data do pagamento<input required type="date" max={dataPagamentoHoje()} disabled={salvando||pagamentoAcao.incerto} value={pagamentoAcao.data_pagamento} onChange={e=>setPagamentoAcao({...pagamentoAcao,data_pagamento:e.target.value})}/></label>
              <label>Forma<select disabled={salvando||pagamentoAcao.incerto} value={pagamentoAcao.forma} onChange={e=>setPagamentoAcao({...pagamentoAcao,forma:e.target.value})}>{FORMAS_PAGAMENTO.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}</select></label>
              <label>Valor recebido<MoneyInput required disabled={salvando||pagamentoAcao.incerto} value={pagamentoAcao.valor} onValueChange={valor=>setPagamentoAcao({...pagamentoAcao,valor})}/></label>
              {pagamentoAcao.forma==="CARTAO"?<label>Parcelas<select disabled={salvando||pagamentoAcao.incerto} value={pagamentoAcao.parcelas} onChange={e=>setPagamentoAcao({...pagamentoAcao,parcelas:e.target.value})}><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option></select></label>:null}
            </div>:<p><strong>{Number(pagamentoAcao.valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong> · {nomeFormaPagamento(pagamentoAcao.forma)} · {new Date(pagamentoAcao.criado_em).toLocaleString("pt-BR")}</p>}
            {pagamentoAcao.acao==="EDITAR"?<label className="venda-pagamento-observacao">Comprovante (PDF, JPG ou PNG)<input disabled={salvando||pagamentoAcao.incerto} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e=>setPagamentoAcao({...pagamentoAcao,comprovante:e.target.files?.[0]??null})}/><small className="muted">Até 10 MB. Sem novo arquivo, o comprovante atual é mantido.</small></label>:null}
            {pagamentoAcao.acao==="EDITAR"?<label className="venda-pagamento-observacao">Observação<textarea disabled={salvando||pagamentoAcao.incerto} rows={2} maxLength={5000} value={pagamentoAcao.observacao} onChange={e=>setPagamentoAcao({...pagamentoAcao,observacao:e.target.value})}/></label>:null}
            <label className="venda-pagamento-observacao">Motivo da alteração<input required disabled={salvando||pagamentoAcao.incerto} minLength={3} maxLength={1000} value={pagamentoAcao.motivo} onChange={e=>setPagamentoAcao({...pagamentoAcao,motivo:e.target.value})}/></label>
            <label><input type="checkbox" disabled={salvando||pagamentoAcao.incerto} checked={pagamentoAcao.conferido} onChange={e=>setPagamentoAcao({...pagamentoAcao,conferido:e.target.checked})}/> Conferi os dados e confirmo esta {pagamentoAcao.acao==="EDITAR"?"alteração":"exclusão"}.</label>
            {erro?<div className="login-error" role="alert">{erro}</div>:null}
            <div className="modal-footer">
              <button type="button" className="button-secondary" disabled={salvando} onClick={cancelarAcaoPagamento} data-ui-action="neutral">Cancelar</button>
              <button type="submit" className={pagamentoAcao.acao==="EXCLUIR"?"button-secondary danger-link":"primary"} disabled={salvando||!pagamentoAcao.conferido||pagamentoAcao.motivo.trim().length<3} title={"Consultar resultado"} data-ui-action={pagamentoAcao.acao==="EXCLUIR"?"delete":"neutral"}>{salvando?"Salvando...":pagamentoAcao.incerto?"Consultar resultado":pagamentoAcao.acao==="EDITAR"?"Salvar pagamento":"Excluir"}</button>
            </div>
          </form>
        </div>
      </div>,document.body)}
    {entregaComSaldo.dialogo}
  </main></AppShell>
}


