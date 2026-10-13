"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {readProductSave,ProductEditConflict,ProductSaveUncertain} from "@/lib/product-save";
import {readProductList} from "@/lib/product-list";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Produto = {
  id:string;
  versao:string;
  codigo:string;
  nome:string;
  tamanho:string|null;
  preco:string|null;
  unidade:string|null;
  ativo:boolean;
  automacao_configurada:boolean;
  automacao_categoria:string|null;
  automacao_tipo_coleta:string|null;
  automacao_personalizacao:boolean;
  automacao_reaproveita_lista:boolean;
  automacao_adicional_xg_xgg:boolean;
  automacao_uso_interno:boolean;
  automacao_regra_especial:string|null;
  automacao_ativa:boolean;
  automacao_status:"CONFIGURADA"|"NAO_CONFIGURADA"|"USO_INTERNO"|"INATIVA";
};

const TAMANHOS=[
  "INFANTIL",
  "TAM. P AO GG",
  "TAM. XG",
  "TAM. XGG"
];

const CATEGORIAS=[
  ["COLETES","Coletes"],
  ["CAMISETAS","Camisetas"],
  ["SHORTS","Shorts"],
  ["ABADAS","Abadás"],
  ["OUTROS","Outros produtos"]
] as const;

const TIPOS_COLETA=[
  ["QUANTIDADE","Somente quantidade"],
  ["QUANTIDADE_TAMANHOS","Quantidade + tamanhos"],
  ["QUANTIDADE_NUMEROS_TAMANHOS","Quantidade + números + tamanhos (sem nomes)"],
  ["QUANTIDADE_LISTA","Quantidade + nome, tamanho e número"],
  ["MEDIDAS","Medidas / metragem"],
  ["INTERNO","Uso interno / não oferecer"]
] as const;

const vazio={
  codigo:"",
  nome:"",
  tamanho:"",
  preco:"",
  unidade:"UN",
  ativo:true,
  automacao_configurar:false,
  automacao_categoria:"",
  automacao_tipo_coleta:"",
  automacao_personalizacao:false,
  automacao_reaproveita_lista:false,
  automacao_adicional_xg_xgg:false,
  automacao_uso_interno:false,
  automacao_regra_especial:""
};

function unidadeLabel(unidade:string|null){
  return String(unidade||"UN").toUpperCase()==="M²"?"m²":"und";
}

function moedaBRL(valor:string|number|null|undefined){
  if(valor==null||valor==="") return "";
  const n=Number(valor);
  if(!Number.isFinite(n)) return "";
  return n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

function formatarCampoMoeda(valor:string){
  const digitos=valor.replace(/\D/g,"");
  if(!digitos) return "";
  const n=Number(digitos)/100;
  return n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}

function moedaParaNumero(valor:string){
  if(!valor) return "";
  const limpo=valor.replace(/[^0-9,]/g,"").replace(/\./g,"").replace(",",".");
  const n=Number(limpo);
  return Number.isFinite(n)?n:"";
}

function automacaoLabel(p:Produto){
  if(p.automacao_status==="USO_INTERNO")return "Uso interno";
  if(p.automacao_status==="CONFIGURADA")return "Configurada";
  if(p.automacao_status==="INATIVA")return "Inativa";
  return "Não configurada";
}

function automacaoBadgeClass(p:Produto){
  if(p.automacao_status==="CONFIGURADA")return "badge ok";
  if(p.automacao_status==="USO_INTERNO")return "badge";
  return "badge off";
}

export default function ProdutosPage(){
  const [itens,setItens]=useState<Produto[]>([]);
  const [busca,setBusca]=useState("");
  const [filtroAutomacao,setFiltroAutomacao]=useState<"TODOS"|"PENDENTES">("TODOS");
  const [modal,setModal]=useState<"novo"|"editar"|null>(null);
  const [form,setForm]=useState<any>(vazio);
  const [selecionado,setSelecionado]=useState<Produto|null>(null);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [conflito,setConflito]=useState(false);

  const [carregando,setCarregando]=useState(true);
  const [erroLeitura,setErroLeitura]=useState("");
  const leitura=useRef<{geracao:number;controller?:AbortController}>({geracao:0});
  async function carregar(){
    leitura.current.controller?.abort();
    const controller=new AbortController(),geracao=++leitura.current.geracao;
    leitura.current.controller=controller;setCarregando(true);setErroLeitura("");
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{
      const fixture=new URL(window.location.href).searchParams.get("fixture")==="UI144"?"&fixture=UI144":"";
      const r=await fetch("/api/produtos?inativos=1"+fixture,{cache:"no-store",signal:controller.signal});
      const rows=await readProductList(r);
      if(geracao!==leitura.current.geracao)return false;
      setItens(rows as Produto[]);return true;
    }catch(e){
      if(geracao!==leitura.current.geracao)return false;
      setItens([]);setErroLeitura(controller.signal.aborted?"A leitura demorou demais. Atualize a lista para tentar novamente.":e instanceof Error?e.message:"Não foi possível carregar os produtos. Tente novamente.");return false;
    }finally{clearTimeout(timeout);if(geracao===leitura.current.geracao)setCarregando(false)}
  }
  useEffect(()=>{void carregar();return()=>{leitura.current.geracao++;leitura.current.controller?.abort()}},[]);

  const pendentes=useMemo(
    ()=>itens.filter(p=>p.automacao_status==="NAO_CONFIGURADA").length,
    [itens]
  );

  const filtrados=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    return itens.filter(p=>{
      if(filtroAutomacao==="PENDENTES"&&p.automacao_status!=="NAO_CONFIGURADA")return false;
      if(!q)return true;
      return [
        p.codigo,p.nome,p.tamanho,unidadeLabel(p.unidade),
        p.ativo?"ativo":"inativo",automacaoLabel(p),p.automacao_categoria
      ].filter(Boolean).some(v=>String(v).toLowerCase().includes(q));
    });
  },[itens,busca,filtroAutomacao]);

  async function novo(){
    setConflito(false);setErro("");
    setSelecionado(null);
    const r=await fetch("/api/produtos?suggest=1",{cache:"no-store"});
    const d=await r.json().catch(()=>({}));
    setForm({...vazio,codigo:d.codigo??""});
    setModal("novo");
  }

  function editar(p:Produto){
    setConflito(false);setSelecionado(p);
    setErro("");
    setForm({
      codigo:p.codigo??"",
      nome:p.nome??"",
      tamanho:p.tamanho??"",
      preco:moedaBRL(p.preco),
      unidade:String(p.unidade||"UN").toUpperCase()==="M²"?"M²":"UN",
      ativo:p.ativo,
      automacao_configurar:Boolean(p.automacao_configurada),
      automacao_categoria:p.automacao_categoria??"",
      automacao_tipo_coleta:p.automacao_tipo_coleta??"",
      automacao_personalizacao:Boolean(p.automacao_personalizacao),
      automacao_reaproveita_lista:Boolean(p.automacao_reaproveita_lista),
      automacao_adicional_xg_xgg:Boolean(p.automacao_adicional_xg_xgg),
      automacao_uso_interno:Boolean(p.automacao_uso_interno),
      automacao_regra_especial:p.automacao_regra_especial??""
    });
    setModal("editar");
  }

  async function salvar(e:FormEvent){
    e.preventDefault();
    if(salvando||conflito)return;
    setSalvando(true);
    setErro("");

    if(modal==="editar"&&form.automacao_configurar){
      if(!form.automacao_categoria){
        setErro("Selecione a categoria da automação do WhatsApp.");
        setSalvando(false);
        return;
      }
      if(!form.automacao_tipo_coleta){
        setErro("Selecione o tipo de coleta da automação do WhatsApp.");
        setSalvando(false);
        return;
      }
    }

    const payload={...(modal==="editar"?{versao:selecionado?.versao}:{}),codigo:form.codigo,nome:form.nome,tamanho:form.tamanho,preco:moedaParaNumero(form.preco),unidade:form.unidade,ativo:form.ativo};

    const url=modal==="editar"&&selecionado?"/api/produtos/"+selecionado.id:"/api/produtos";
    try{
    let r:Response;
    try{r=await fetch(url,{
      method:modal==="editar"?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)
    })}catch{throw new ProductSaveUncertain("Não foi possível confirmar a gravação. Feche o formulário e confira a lista atual antes de tentar novamente.")}
    await readProductSave(r,modal==="editar");

    if(modal==="editar"&&selecionado&&form.automacao_configurar){
      const ar=await fetch("/api/produtos/"+selecionado.id+"/automacao",{
        method:"PUT",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          categoria:form.automacao_categoria,
          tipo_coleta:form.automacao_tipo_coleta,
          personalizacao:form.automacao_personalizacao,
          reaproveita_lista:form.automacao_reaproveita_lista,
          adicional_xg_xgg:form.automacao_adicional_xg_xgg,
          uso_interno:form.automacao_tipo_coleta==="INTERNO"||form.automacao_uso_interno,
          regra_especial:form.automacao_regra_especial,
          ativo:true
        })
      });
      const ad=await ar.json().catch(()=>({}));
      if(!ar.ok){
        setErro("Produto salvo, mas a automação não foi atualizada: "+(ad.erro??"erro desconhecido."));
        setSalvando(false);
        await carregar();
        return;
      }
    }

    setModal(null);
    await carregar();
    }catch(e){
      setErro(e instanceof Error?e.message:"Não foi possível confirmar a gravação. Confira a lista atual.");
      if(e instanceof ProductEditConflict||e instanceof ProductSaveUncertain){setConflito(true);await carregar()}
    }finally{setSalvando(false)}
  }

  async function excluir(p:Produto){
    const r=await fetch("/api/produtos/"+p.id,{method:"DELETE"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      alert(d.erro??"Não foi possível excluir.");
      return;
    }
    await carregar();
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Produtos</h1>
        <p className="muted">Cadastro de produtos, valores e automações do atendimento pelo WhatsApp.</p>
      </div>
      <button className="primary" disabled={salvando||carregando||Boolean(erroLeitura)} onClick={novo}>+ Novo Produto</button>
    </div>

    {carregando?<p role="status">Carregando produtos…</p>:erroLeitura?<div role="alert"><p>{erroLeitura}</p><button type="button" onClick={()=>void carregar()}>Atualizar lista</button></div>:null}
    {!carregando&&!erroLeitura&&<div className="summary-strip">
      <div><span>Total de Produtos</span><strong>{itens.length}</strong></div>
      <div><span>Ativos</span><strong>{itens.filter(p=>p.ativo).length}</strong></div>
      <div><span>Automação Configurada</span><strong>{itens.filter(p=>p.automacao_status==="CONFIGURADA").length}</strong></div>
      <div><span>Sem Automação</span><strong>{pendentes}</strong></div>
    </div>}

    <div className="toolbar">
      <input
        className="search"
        placeholder="Buscar por código, produto, tamanho ou automação..."
        value={busca}
        onChange={e=>setBusca(e.target.value)}
      />
      <button
        type="button"
        className={filtroAutomacao==="PENDENTES"?"primary":"button-secondary"}
        onClick={()=>setFiltroAutomacao(filtroAutomacao==="PENDENTES"?"TODOS":"PENDENTES")}
      >
        {filtroAutomacao==="PENDENTES"?"Mostrando sem automação":"Somente sem automação"}
      </button>
      <button type="button" className="button-secondary filter-clear" onClick={()=>{setBusca("");setFiltroAutomacao("TODOS")}}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    {!carregando&&!erroLeitura&&<div className="table-wrap mobile-cards-table">
      <table className="data-table">
        <thead><tr>
          <th>Código</th>
          <th>Produto</th>
          <th>Tamanho</th>
          <th>Unidade</th>
          <th>Valor</th>
          <th>Automação WhatsApp</th>
          <th>Status</th>
          <th>Ações</th>
        </tr></thead>
        <tbody>
          {filtrados.map(p=><tr key={p.id}>
            <td><strong>{p.codigo}</strong></td>
            <td>{p.nome}</td>
            <td><span className="product-size-pill">{p.tamanho||"-"}</span></td>
            <td>{unidadeLabel(p.unidade)}</td>
            <td>{p.preco!=null?Number(p.preco).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"-"}</td>
            <td>
              <span className={automacaoBadgeClass(p)}>{automacaoLabel(p)}</span>
              {p.automacao_categoria&&p.automacao_status!=="NAO_CONFIGURADA"
                ?<small className="muted" style={{display:"block",marginTop:4}}>{p.automacao_categoria}</small>
                :null}
            </td>
            <td><span className={p.ativo?"badge ok":"badge off"}>{p.ativo?"Ativo":"Inativo"}</span></td>
            <td className="actions">
              <ActionsMenu items={[
                {label:p.automacao_status==="NAO_CONFIGURADA"?"Editar / Configurar automação":"Editar",icon:"edit",tone:"primary",onClick:()=>editar(p)},
                {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Excluir produto",confirmMessage:'Deseja realmente excluir o produto "'+p.nome+'"?',onClick:()=>excluir(p)}
              ]}/>
            </td>
          </tr>)}
          {!filtrados.length&&<tr><td colSpan={8} className="empty">Nenhum produto encontrado.</td></tr>}
        </tbody>
      </table>
    </div>}

    {modal&&<div className="modal-backdrop" onMouseDown={()=>{if(!salvando)setModal(null)}}>
      <div className="modal large" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <h2>{modal==="novo"?"Cadastrar produto":"Editar produto"}</h2>
          <button disabled={salvando} onClick={()=>setModal(null)}>✕</button>
        </div>

        <form onSubmit={salvar}>
          <h3>Dados do produto</h3>
          <div className="form-grid">
            <label>
              Código *
              <input
                required
                value={form.codigo}
                onChange={e=>setForm({...form,codigo:e.target.value.toUpperCase()})}
              />
            </label>

            <label className="span2">
              Produto *
              <input
                required
                value={form.nome}
                onChange={e=>setForm({...form,nome:e.target.value})}
              />
            </label>

            <label className="span2">
              Tamanho
              <div className="product-size-options">
                {form.tamanho&&!TAMANHOS.includes(form.tamanho)&&<button type="button" aria-label={form.tamanho} aria-pressed={true} className="active" onClick={()=>setForm({...form,tamanho:""})}>{form.tamanho}</button>}
                {TAMANHOS.map(tamanho=><button
                  key={tamanho}
                  aria-label={tamanho}
                  aria-pressed={form.tamanho===tamanho}
                  type="button"
                  className={form.tamanho===tamanho?"active":""}
                  onClick={()=>setForm({...form,tamanho:form.tamanho===tamanho?"":tamanho})}
                >{tamanho}</button>)}
              </div>
            </label>

            <label>
              Unidade
              <select value={form.unidade} onChange={e=>setForm({...form,unidade:e.target.value})}>
                <option value="UN">und</option>
                <option value="M²">m²</option>
              </select>
            </label>

            <label>
              Valor
              <input
                type="text"
                inputMode="numeric"
                placeholder="R$ 0,00"
                value={form.preco}
                onChange={e=>setForm({...form,preco:formatarCampoMoeda(e.target.value)})}
              />
            </label>
          </div>

          {modal==="novo"?<div className="product-status-control">
            <div>
              <strong>Automação do WhatsApp</strong>
              <span>Não configurada</span>
              <small className="muted">Após cadastrar, edite o produto para definir o fluxo automático de atendimento.</small>
            </div>
          </div>:null}

          {modal==="editar"?<>
            <h3>Automação do WhatsApp</h3>
            {!form.automacao_configurar?<div className="product-status-control">
              <div>
                <strong>Este produto ainda não possui automação</strong>
                <span>Ele ficará visível como “Não configurada” na lista de produtos.</span>
              </div>
              <button
                type="button"
                className="primary"
                onClick={()=>setForm({...form,automacao_configurar:true})}
              >
                Configurar automação
              </button>
            </div>:<div className="form-grid">
              <label>
                Categoria *
                <select
                  required
                  value={form.automacao_categoria}
                  onChange={e=>setForm({...form,automacao_categoria:e.target.value})}
                >
                  <option value="">Selecione</option>
                  {CATEGORIAS.map(([valor,label])=><option key={valor} value={valor}>{label}</option>)}
                </select>
              </label>

              <label className="span2">
                Tipo de coleta *
                <select
                  required
                  value={form.automacao_tipo_coleta}
                  onChange={e=>{
                    const tipo=e.target.value;
                    setForm({
                      ...form,
                      automacao_tipo_coleta:tipo,
                      automacao_uso_interno:tipo==="INTERNO",
                      automacao_personalizacao:tipo==="QUANTIDADE_LISTA"?true:form.automacao_personalizacao
                    });
                  }}
                >
                  <option value="">Selecione</option>
                  {TIPOS_COLETA.map(([valor,label])=><option key={valor} value={valor}>{label}</option>)}
                </select>
              </label>

              <label className="product-automation-check">
                <input
                  type="checkbox"
                  checked={Boolean(form.automacao_personalizacao)}
                  onChange={e=>setForm({...form,automacao_personalizacao:e.target.checked})}
                />
                <span>Exige personalização</span>
              </label>

              <label className="product-automation-check">
                <input
                  type="checkbox"
                  checked={Boolean(form.automacao_reaproveita_lista)}
                  onChange={e=>setForm({...form,automacao_reaproveita_lista:e.target.checked})}
                />
                <span>Pode reaproveitar lista</span>
              </label>

              <label className="product-automation-check">
                <input
                  type="checkbox"
                  checked={Boolean(form.automacao_adicional_xg_xgg)}
                  onChange={e=>setForm({...form,automacao_adicional_xg_xgg:e.target.checked})}
                />
                <span>Aplicar adicionais XG/XGG</span>
              </label>

              <label className="span2">
                Regra especial / orientação
                <textarea
                  rows={3}
                  value={form.automacao_regra_especial}
                  onChange={e=>setForm({...form,automacao_regra_especial:e.target.value})}
                  placeholder="Ex.: perguntar apenas tamanhos; reaproveitar lista da camisa; calcular largura x comprimento..."
                />
              </label>
            </div>}
          </>:null}

          {modal==="editar"?<div className="product-status-control">
            <div>
              <strong>Situação do produto</strong>
              <span>{form.ativo?"Ativo":"Inativo"}</span>
            </div>
            <button
              type="button"
              className={form.ativo?"button-secondary danger-link":"primary"}
              onClick={()=>setForm({...form,ativo:!form.ativo})}
            >
              {form.ativo?"Desativar produto":"Ativar produto"}
            </button>
          </div>:null}

          {erro&&<div className="login-error">{erro}</div>}

          <div className="modal-footer">
            <button type="button" disabled={salvando} onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando||conflito}>
              {salvando?"Salvando...":"Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>}
  </main></AppShell>;
}

