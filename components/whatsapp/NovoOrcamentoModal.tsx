"use client";

import {FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState} from "react";
import {calcularDescontoOrcamento} from "@/lib/quote-discount";

type Produto={id:string;codigo:string;nome:string;tamanho:string|null;preco:string|number|null};
type Item={produto_id:string;produto_busca:string;descricao:string;quantidade:string;valor_unitario:string;desconto:string};
type Formulario={cliente_id:string;cliente_nome:string;vendedor_id:string;equipe_empresa:string;prazo_dias_uteis:string;observacoes:string;desconto_tipo:string;desconto_valor:string;itens:Item[];whatsapp_thread_id:string;novo_orcamento:true;processo_anterior_id:string|null;solicitacao_id:string};
const moeda=(valor:number)=>valor.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const produtoLabel=(p:Produto)=>[p.codigo,p.nome,p.tamanho||"SEM TAMANHO",p.preco==null?"Sem valor":moeda(Number(p.preco))].join(" — ");

export default function NovoOrcamentoModal({conversaId,nome,onClose,onCreated}:{conversaId:string;nome:string;onClose:()=>void;onCreated:(id:string)=>Promise<void>}){
  const [form,setForm]=useState<Formulario|null>(null);
  const [produtos,setProdutos]=useState<Produto[]>([]);
  const [vendedores,setVendedores]=useState<Array<{id:string;nome:string}>>([]);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [carregando,setCarregando]=useState(true);
  const enviando=useRef(false);
  // Reutilizada em toda tentativa deste formulário: o servidor evita duplicatas.
  const solicitacao=useRef("");
  const dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const anterior=document.activeElement as HTMLElement|null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return ()=>anterior?.focus();
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    async function preparar(){
      try{
        const r=await fetch("/api/whatsapp/conversas/"+encodeURIComponent(conversaId)+"/gerar-orcamento?novo=1",{cache:"no-store",signal:controller.signal});
        const d=await r.json();
        if(!r.ok||!d.ok)throw Error(d.erro||"Não foi possível preparar o orçamento.");
        if(controller.signal.aborted)return;
        if(!solicitacao.current)solicitacao.current=crypto.randomUUID();
        setProdutos(d.produtos||[]);setVendedores(d.vendedores||[]);
        setForm({cliente_id:d.cliente.id,cliente_nome:d.cliente.nome,vendedor_id:d.vendedor_id||"",equipe_empresa:d.cliente.equipe_empresa||"",prazo_dias_uteis:"10",observacoes:"",desconto_tipo:"VALOR",desconto_valor:"0",itens:[],whatsapp_thread_id:conversaId,novo_orcamento:true,processo_anterior_id:d.processo_anterior_id||null,solicitacao_id:solicitacao.current});
      }catch(error:any){if(!controller.signal.aborted)setErro(error.message||"Não foi possível carregar o formulário.");}
      finally{if(!controller.signal.aborted)setCarregando(false);}
    }
    void preparar();return ()=>controller.abort();
  },[conversaId]);
  const calculo=useMemo(()=>{
    try{return {...calcularDescontoOrcamento(form?.itens||[],form?.desconto_tipo||"VALOR",form?.desconto_valor||0),erro:""};}
    catch(error:any){return {subtotal:0,desconto:0,total:0,erro:error.message};}
  },[form]);
  function alterar(campo:keyof Formulario,valor:string){setForm(f=>f?{...f,[campo]:valor}:f);}
  function item(index:number,campo:keyof Item,valor:string){
    setForm(f=>{
      if(!f)return f;
      const itens=f.itens.map(i=>({...i}));itens[index][campo]=valor;
      if(campo==="produto_busca"){
        const p=produtos.find(p=>produtoLabel(p).toLowerCase()===valor.trim().toLowerCase()||String(p.codigo).toLowerCase()===valor.trim().toLowerCase());
        itens[index].produto_id=p?.id||"";
        if(p){itens[index].produto_busca=produtoLabel(p);itens[index].descricao=p.nome;itens[index].valor_unitario=p.preco==null?"":String(p.preco);}
      }
      return {...f,itens};
    });
  }
  async function salvar(e:FormEvent){
    e.preventDefault();if(!form||enviando.current)return;
    if(!form.cliente_nome.trim()){setErro("Informe o nome do cliente.");return;}
    if(!form.itens.length){setErro("Adicione pelo menos um produto.");return;}
    if(form.itens.some(i=>!i.produto_id)){setErro("Selecione um produto do cadastro em cada item.");return;}
    if(calculo.erro){setErro(calculo.erro);return;}
    enviando.current=true;setSalvando(true);setErro("");
    try{
      const r=await fetch("/api/orcamentos",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});
      const d=await r.json();
      if(!r.ok||!d.id)throw Error(d.erro||"Não foi possível salvar. Tente novamente neste formulário.");
      await onCreated(d.id);
    }catch(error:any){setErro(error.message||"Falha de conexão. Tente novamente neste formulário.");}
    finally{enviando.current=false;setSalvando(false);}
  }
  function teclado(e:KeyboardEvent<HTMLDivElement>){
    if(e.key==="Escape"){e.stopPropagation();if(!enviando.current)onClose();}
    if(e.key!=="Tab")return;
    const campos=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]'));
    const primeiro=campos[0],ultimo=campos[campos.length-1];
    if(e.shiftKey&&document.activeElement===primeiro){e.preventDefault();ultimo?.focus();}
    else if(!e.shiftKey&&document.activeElement===ultimo){e.preventDefault();primeiro?.focus();}
  }
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!enviando.current)onClose();}}>
    <div ref={dialog} className="modal large wa-new-quote-modal" role="dialog" aria-modal="true" aria-labelledby="wa-new-quote-title" onKeyDown={teclado}>
      <div className="modal-head"><div><h2 id="wa-new-quote-title">Novo orçamento</h2><p className="muted">{nome} · Após salvar, este será o pedido atual da conversa.</p></div><button type="button" disabled={salvando} onClick={onClose} aria-label="Fechar novo orçamento" data-ui-icon="true" data-ui-action="neutral">✕</button></div>
      {carregando?<p role="status">Carregando cliente e produtos...</p>:null}
      {form?<form onSubmit={salvar}>
        <fieldset disabled={salvando} className="wa-quote-fields">
          <div className="form-grid">
            <label className="span2">Nome do cliente *<input required maxLength={100} value={form.cliente_nome} onChange={e=>alterar("cliente_nome",e.target.value)}/><small className="muted">Ao criar o orçamento, este nome também será usado no contato do WhatsApp.</small></label>
            <label>Vendedor *<select required value={form.vendedor_id} onChange={e=>alterar("vendedor_id",e.target.value)}><option value="">Selecione</option>{vendedores.map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>
            <label className="span2">Equipe / Empresa<input value={form.equipe_empresa} onChange={e=>alterar("equipe_empresa",e.target.value)}/></label>
            <label>Prazo em dias úteis<input required type="number" min="1" max="365" step="1" value={form.prazo_dias_uteis} onChange={e=>alterar("prazo_dias_uteis",e.target.value)}/></label>
          </div>
          <div className="wa-quote-products-head"><h3>Produtos</h3><button type="button" onClick={()=>setForm(f=>f?{...f,itens:[...f.itens,{produto_id:"",produto_busca:"",descricao:"",quantidade:"1",valor_unitario:"",desconto:"0"}]}:f)} data-ui-action="add">+ Adicionar produto</button></div>
          {form.itens.map((i,index)=><div key={index} className="wa-quote-item form-grid">
            <label className="span2">Produto *<input required autoComplete="off" list={"wa-quote-products-"+index} placeholder="Digite código, produto ou tamanho..." value={i.produto_busca} onChange={e=>item(index,"produto_busca",e.target.value)}/><datalist id={"wa-quote-products-"+index}>{produtos.map(p=><option key={p.id} value={produtoLabel(p)}/>)}</datalist></label>
            <label>Quantidade *<input required type="number" min="0.001" step="0.001" value={i.quantidade} onChange={e=>item(index,"quantidade",e.target.value)}/></label>
            <label className="span2">Descrição<input value={i.descricao} onChange={e=>item(index,"descricao",e.target.value)}/></label>
            <label>Valor unitário *<input required type="number" min="0" step="0.01" value={i.valor_unitario} onChange={e=>item(index,"valor_unitario",e.target.value)}/></label>
            <button type="button" className="danger-link" onClick={()=>setForm(f=>f?{...f,itens:f.itens.filter((_,j)=>j!==index)}:f)} data-ui-action="delete">Remover item {index+1}</button>
          </div>)}
          {!form.itens.length?<p className="muted">Adicione pelo menos um produto.</p>:null}
          <div className="form-grid">
            <label>Tipo de desconto<select value={form.desconto_tipo} onChange={e=>alterar("desconto_tipo",e.target.value)}><option value="VALOR">Valor em reais (R$)</option><option value="PERCENTUAL">Percentual (%)</option></select></label>
            <label>{form.desconto_tipo==="PERCENTUAL"?"Desconto geral (%)":"Desconto geral (R$)"}<input type="number" min="0" step="0.01" max={form.desconto_tipo==="PERCENTUAL"?100:undefined} value={form.desconto_valor} onChange={e=>alterar("desconto_valor",e.target.value)}/></label>
          </div>
          <div className="wa-quote-summary"><span>Subtotal: {moeda(calculo.subtotal)}</span><span>Desconto: {moeda(calculo.desconto)}</span><strong>Total: {moeda(calculo.total)}</strong></div>
          <label className="wa-quote-observations">Observações<textarea rows={3} value={form.observacoes} onChange={e=>alterar("observacoes",e.target.value)}/></label>
        </fieldset>
        {calculo.erro?<p className="login-error" role="alert">{calculo.erro}</p>:null}
        {erro?<p className="login-error" role="alert">{erro}</p>:null}
        <div className="modal-footer"><button type="button" disabled={salvando} onClick={onClose} data-ui-action="neutral">Cancelar</button><button type="submit" disabled={salvando||!!calculo.erro||!form.itens.length} data-ui-action="add">{salvando?"Salvando...":"Criar orçamento"}</button></div>
      </form>:erro?<p className="login-error" role="alert">{erro}</p>:null}
    </div>
  </div>;
}
