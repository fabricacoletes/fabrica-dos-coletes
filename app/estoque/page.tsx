"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type EstoqueItem = {
  produto_id:string; codigo:string; nome:string; unidade:string|null; ativo:boolean;
  quantidade_atual:string|number; atualizado_em:string|null;
};

type Movimento = {
  id:string; tipo:string; quantidade:string|number; valor:string|number|null; observacao:string|null;
  criado_em:string; codigo:string; produto_nome:string; fornecedor_nome:string|null; usuario_nome:string|null;
};

type Fornecedor = { id:string; nome_razao_social:string };

export default function EstoquePage(){
  const [estoque,setEstoque]=useState<EstoqueItem[]>([]);
  const [movimentos,setMovimentos]=useState<Movimento[]>([]);
  const [fornecedores,setFornecedores]=useState<Fornecedor[]>([]);
  const [busca,setBusca]=useState("");
  const [modal,setModal]=useState<"entrada"|"ajuste"|null>(null);
  const [form,setForm]=useState<any>({produto_id:"",quantidade:"",fornecedor_id:"",valor:"",observacao:""});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  async function carregar(){
    const r=await fetch("/api/estoque",{cache:"no-store"});
    const d=await r.json();
    setEstoque(d.estoque??[]);
    setMovimentos(d.movimentacoes??[]);
    setFornecedores(d.fornecedores??[]);
  }

  useEffect(()=>{carregar()},[]);

  const filtrados=useMemo(()=>{
    const q=busca.trim().toLowerCase();
    if(!q)return estoque;
    return estoque.filter(i=>[i.codigo,i.nome].some(v=>String(v).toLowerCase().includes(q)));
  },[estoque,busca]);

  function abrir(tipo:"entrada"|"ajuste", produtoId?:string){
    setErro("");
    setForm({produto_id:produtoId??"",quantidade:"",fornecedor_id:"",valor:"",observacao:""});
    setModal(tipo);
  }

  async function salvar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");
    const payload={
      ...form,
      tipo:modal==="entrada"?"ENTRADA":"AJUSTE_MANUAL"
    };
    const r=await fetch("/api/estoque/movimentar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível movimentar o estoque.");setSalvando(false);return}
    setModal(null);setSalvando(false);await carregar();
  }

  function nomeTipo(tipo:string){
    if(tipo==="ENTRADA")return "Entrada";
    if(tipo==="SAIDA_AUTOMATICA")return "Saída automática";
    if(tipo==="AJUSTE_MANUAL")return "Ajuste manual";
    return tipo;
  }

  return <AppShell title="Painel de Controle"><main className="content standalone bs-page">
    <div className="page-head bs-page-head">
      <div>
        <h1>Estoque</h1>
        <p className="muted">Saldo atual e movimentações de produtos.</p>
      </div>
      <div>
        <button onClick={()=>abrir("ajuste")}>Ajustar Estoque</button>
        <button className="primary" onClick={()=>abrir("entrada")}>+ Registrar Entrada</button>
      </div>
    </div>

    <div className="summary-strip">
      <div><span>Produtos no Estoque</span><strong>{estoque.length}</strong></div>
      <div><span>Com Saldo</span><strong>{estoque.filter(i=>Number(i.quantidade_atual||0)>0).length}</strong></div>
      <div><span>Sem Saldo</span><strong>{estoque.filter(i=>Number(i.quantidade_atual||0)<=0).length}</strong></div>
      <div><span>Saldo Total</span><strong>{estoque.reduce((s,i)=>s+Number(i.quantidade_atual||0),0).toLocaleString("pt-BR")}</strong></div>
    </div>

    <div className="toolbar">
      <input className="search" placeholder="Buscar produto ou código..." value={busca} onChange={e=>setBusca(e.target.value)}/>
    
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Código</th><th>Produto</th><th>Unidade</th><th>Estoque atual</th><th>Última atualização</th><th>Ações</th>
    </tr></thead><tbody>
      {filtrados.map(i=><tr key={i.produto_id}>
        <td><strong>{i.codigo}</strong></td>
        <td>{i.nome}</td>
        <td>{i.unidade||"UN"}</td>
        <td><strong>{Number(i.quantidade_atual).toLocaleString("pt-BR")}</strong></td>
        <td>{i.atualizado_em?new Date(i.atualizado_em).toLocaleString("pt-BR"):"-"}</td>
        <td className="actions">
          <ActionsMenu items={[
            {label:"Entrada",icon:"enter",onClick:()=>abrir("entrada",i.produto_id)},
            {label:"Ajustar",icon:"adjust",tone:"primary",onClick:()=>abrir("ajuste",i.produto_id)}
          ]}/>
        </td>
      </tr>)}
      {!filtrados.length&&<tr><td colSpan={6} className="empty">Nenhum produto encontrado.</td></tr>}
    </tbody></table></div>

    <h2 style={{marginTop:32}}>Últimas movimentações</h2>
    <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
      <th>Data</th><th>Produto</th><th>Tipo</th><th>Quantidade</th><th>Fornecedor</th><th>Usuário</th><th>Observação</th>
    </tr></thead><tbody>
      {movimentos.map(m=><tr key={m.id}>
        <td>{new Date(m.criado_em).toLocaleString("pt-BR")}</td>
        <td>{m.codigo} — {m.produto_nome}</td>
        <td>{nomeTipo(m.tipo)}</td>
        <td>{Number(m.quantidade).toLocaleString("pt-BR")}</td>
        <td>{m.fornecedor_nome||"-"}</td>
        <td>{m.usuario_nome||"-"}</td>
        <td>{m.observacao||"-"}</td>
      </tr>)}
      {!movimentos.length&&<tr><td colSpan={7} className="empty">Nenhuma movimentação registrada.</td></tr>}
    </tbody></table></div>

    {modal&&<div className="modal-backdrop" onMouseDown={()=>setModal(null)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{modal==="entrada"?"Registrar Entrada":"Ajustar Estoque"}</h2><button onClick={()=>setModal(null)}>✕</button></div>
        <form onSubmit={salvar}>
          <div className="form-grid">
            <label className="span2">Produto *
              <select required value={form.produto_id} onChange={e=>setForm({...form,produto_id:e.target.value})}>
                <option value="">Selecione</option>
                {estoque.filter(i=>i.ativo).map(i=><option key={i.produto_id} value={i.produto_id}>{i.codigo} — {i.nome}</option>)}
              </select>
            </label>
            <label>{modal==="entrada"?"Quantidade de entrada *":"Novo saldo *"}
              <input required type="number" step="0.001" min="0" value={form.quantidade} onChange={e=>setForm({...form,quantidade:e.target.value})}/>
            </label>

            {modal==="entrada"&&<>
              <label>Fornecedor
                <select value={form.fornecedor_id} onChange={e=>setForm({...form,fornecedor_id:e.target.value})}>
                  <option value="">Sem fornecedor</option>
                  {fornecedores.map(f=><option key={f.id} value={f.id}>{f.nome_razao_social}</option>)}
                </select>
              </label>
              <label>Valor da entrada
                <input type="number" step="0.01" min="0" value={form.valor} onChange={e=>setForm({...form,valor:e.target.value})}/>
              </label>
            </>}
          </div>

          <h3>Observação</h3>
          <textarea rows={3} value={form.observacao} onChange={e=>setForm({...form,observacao:e.target.value})}/>

          {modal==="ajuste"&&<p className="muted">O ajuste registra a diferença entre o saldo anterior e o novo saldo para manter o histórico.</p>}
          {erro&&<div className="login-error">{erro}</div>}

          <div className="modal-footer">
            <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvando}>{salvando?"Salvando...":"Confirmar"}</button>
          </div>
        </form>
      </div>
    </div>}
  </main></AppShell>
}
