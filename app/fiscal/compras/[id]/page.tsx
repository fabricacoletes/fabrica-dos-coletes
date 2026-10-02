"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";

type Item={
  id:string;codigo_fornecedor:string|null;descricao_fornecedor:string;ncm:string|null;
  unidade:string|null;quantidade:string|number;valor_unitario:string|number;valor_total:string|number;
  produto_sugerido_id:string|null;produto_confirmado_id:string|null;confianca_sugestao:string|number|null;
  sugerido_codigo:string|null;sugerido_nome:string|null;confirmado_codigo:string|null;confirmado_nome:string|null;
};
type Produto={id:string;codigo:string;nome:string;unidade:string|null};
type Fornecedor={id:string;nome_razao_social:string;cpf_cnpj:string|null};

export default function CompraXmlDetalhe(){
  const params=useParams<{id:string}>();
  const id=params.id;
  const [compra,setCompra]=useState<any>(null);
  const [itens,setItens]=useState<Item[]>([]);
  const [produtos,setProdutos]=useState<Produto[]>([]);
  const [fornecedores,setFornecedores]=useState<Fornecedor[]>([]);
  const [fornecedorId,setFornecedorId]=useState("");
  const [vinculos,setVinculos]=useState<Record<string,string>>({});
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);

  const [modalProduto,setModalProduto]=useState(false);
  const [itemProduto,setItemProduto]=useState<Item|null>(null);
  const [salvandoProduto,setSalvandoProduto]=useState(false);
  const [erroProduto,setErroProduto]=useState("");
  const [formProduto,setFormProduto]=useState<any>({
    codigo:"",nome:"",unidade:"UN",ncm:"",cfop_padrao:"",cst_csosn:"",preco:""
  });

  async function carregar(){
    const r=await fetch("/api/fiscal/compras-xml/"+id,{cache:"no-store"});
    const d=await r.json();
    if(!r.ok){setErro(d.erro??"Não foi possível carregar.");return}
    setCompra(d.compra);
    setItens(d.itens??[]);
    setProdutos(d.produtos??[]);
    setFornecedores(d.fornecedores??[]);
    setFornecedorId(d.compra?.fornecedor_id??"");
    const inicial:Record<string,string>={};
    for(const i of d.itens??[])inicial[i.id]=i.produto_confirmado_id||i.produto_sugerido_id||"";
    setVinculos(inicial);
  }

  useEffect(()=>{if(id)carregar()},[id]);

  async function abrirCriarProduto(item:Item){
    setItemProduto(item);
    setErroProduto("");

    let codigo="";
    try{
      const r=await fetch("/api/produtos?suggest=1",{cache:"no-store"});
      const d=await r.json();
      codigo=d.codigo??"";
    }catch{}

    setFormProduto({
      codigo,
      nome:item.descricao_fornecedor||"",
      unidade:item.unidade||"UN",
      ncm:item.ncm||"",
      cfop_padrao:"",
      cst_csosn:"",
      preco:""
    });
    setModalProduto(true);
  }

  async function criarProduto(e:FormEvent){
    e.preventDefault();
    if(!itemProduto)return;

    setSalvandoProduto(true);setErroProduto("");

    const r=await fetch("/api/produtos",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        codigo:formProduto.codigo,
        nome:formProduto.nome,
        unidade:formProduto.unidade||"UN",
        ncm:formProduto.ncm||null,
        cfop_padrao:formProduto.cfop_padrao||null,
        cst_csosn:formProduto.cst_csosn||null,
        preco:formProduto.preco,
        ativo:true
      })
    });

    const d=await r.json().catch(()=>({}));

    if(!r.ok){
      setErroProduto(d.erro??"Não foi possível criar o produto.");
      setSalvandoProduto(false);
      return;
    }

    const novoId=String(d.id);
    setVinculos(v=>({...v,[itemProduto.id]:novoId}));
    setModalProduto(false);
    setItemProduto(null);
    setSalvandoProduto(false);

    const produtosResp=await fetch("/api/produtos",{cache:"no-store"});
    const produtosJson=await produtosResp.json();
    setProdutos(produtosJson.produtos??[]);
  }

  async function confirmar(){
    if(!compra||compra.status==="CONFIRMADA")return;

    const faltando=itens.filter(i=>!vinculos[i.id]);
    if(faltando.length){
      alert("Existem itens sem produto vinculado.");
      return;
    }

    if(!confirm("Confirmar os vínculos e lançar todos os itens no estoque?"))return;

    setSalvando(true);setErro("");
    const r=await fetch("/api/fiscal/compras-xml/"+id+"/confirmar",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        fornecedor_id:fornecedorId||null,
        itens:itens.map(i=>({item_id:i.id,produto_id:vinculos[i.id]}))
      })
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível confirmar.");setSalvando(false);return}
    setSalvando(false);await carregar();
  }

  if(!compra)return <main className="content standalone"><p>{erro||"Carregando..."}</p></main>;

  return <main className="content standalone">
    <div className="page-head">
      <div>
        <a href="/fiscal/compras">← Voltar aos XMLs</a>
        <h1 style={{marginTop:10}}>Conferência da NF-e {compra.numero_nfe||""}</h1>
        <p className="muted">{compra.fornecedor_nome||"Fornecedor"} · {Number(compra.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
      </div>
      {compra.status!=="CONFIRMADA"?<button className="primary" onClick={confirmar} disabled={salvando}>{salvando?"Confirmando...":"Confirmar e dar entrada no estoque"}</button>:null}
    </div>

    <div className="card" style={{marginBottom:20}}>
      <label>Fornecedor cadastrado
        <select value={fornecedorId} disabled={compra.status==="CONFIRMADA"} onChange={e=>setFornecedorId(e.target.value)}>
          <option value="">Não vinculado</option>
          {fornecedores.map(f=><option key={f.id} value={f.id}>{f.nome_razao_social}{f.cpf_cnpj?" — "+f.cpf_cnpj:""}</option>)}
        </select>
      </label>
      {!compra.fornecedor_id&&<p className="muted">O CNPJ do XML não foi encontrado automaticamente no cadastro de fornecedores.</p>}
    </div>

    <div className="table-wrap"><table className="data-table"><thead><tr>
      <th>Cód. fornecedor</th><th>Item do XML</th><th>NCM</th><th>Qtd.</th><th>V. unit.</th><th>Total</th><th>Sugestão</th><th>Produto confirmado</th>
    </tr></thead><tbody>
      {itens.map(i=><tr key={i.id}>
        <td>{i.codigo_fornecedor||"-"}</td>
        <td><strong>{i.descricao_fornecedor}</strong><div className="muted">{i.unidade||"UN"}</div></td>
        <td>{i.ncm||"-"}</td>
        <td>{Number(i.quantidade||0).toLocaleString("pt-BR")}</td>
        <td>{Number(i.valor_unitario||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td>{Number(i.valor_total||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
        <td>
          {i.sugerido_nome
            ? <><strong>{i.sugerido_codigo} — {i.sugerido_nome}</strong><div className="muted">Confiança: {Number(i.confianca_sugestao||0)}%</div></>
            : <span className="muted">Sem sugestão segura</span>}
        </td>
        <td>
          {compra.status==="CONFIRMADA"
            ? <strong>{i.confirmado_codigo} — {i.confirmado_nome}</strong>
            : <div style={{display:"grid",gap:6}}>
                <select value={vinculos[i.id]||""} onChange={e=>setVinculos({...vinculos,[i.id]:e.target.value})}>
                  <option value="">Selecione</option>
                  {produtos.map(p=><option key={p.id} value={p.id}>{p.codigo} — {p.nome}</option>)}
                </select>
                <button type="button" onClick={()=>abrirCriarProduto(i)}>+ Criar produto</button>
              </div>}
        </td>
      </tr>)}
    </tbody></table></div>

    {erro&&<div className="login-error" style={{marginTop:14}}>{erro}</div>}

    {modalProduto&&itemProduto&&<div className="modal-backdrop" onMouseDown={()=>setModalProduto(false)}>
      <div className="modal" onMouseDown={e=>e.stopPropagation()}>
        <div className="modal-head">
          <h2>Criar produto pelo XML</h2>
          <button onClick={()=>setModalProduto(false)}>✕</button>
        </div>

        <form onSubmit={criarProduto}>
          <p className="muted">Revise os dados antes de criar. O novo produto será vinculado automaticamente a este item.</p>

          <div className="form-grid">
            <label>Código
              <input required value={formProduto.codigo} onChange={e=>setFormProduto({...formProduto,codigo:e.target.value.toUpperCase()})}/>
            </label>
            <label className="span2">Nome *
              <input required value={formProduto.nome} onChange={e=>setFormProduto({...formProduto,nome:e.target.value})}/>
            </label>
            <label>Unidade
              <input value={formProduto.unidade} onChange={e=>setFormProduto({...formProduto,unidade:e.target.value.toUpperCase()})}/>
            </label>
            <label>NCM
              <input value={formProduto.ncm} onChange={e=>setFormProduto({...formProduto,ncm:e.target.value})}/>
            </label>
            <label>CFOP padrão
              <input value={formProduto.cfop_padrao} onChange={e=>setFormProduto({...formProduto,cfop_padrao:e.target.value})}/>
            </label>
            <label>CST/CSOSN
              <input value={formProduto.cst_csosn} onChange={e=>setFormProduto({...formProduto,cst_csosn:e.target.value})}/>
            </label>
            <label>Preço de venda
              <input type="number" min="0" step="0.01" value={formProduto.preco} onChange={e=>setFormProduto({...formProduto,preco:e.target.value})}/>
            </label>
          </div>

          {erroProduto&&<div className="login-error">{erroProduto}</div>}

          <div className="modal-footer">
            <button type="button" onClick={()=>setModalProduto(false)}>Cancelar</button>
            <button className="primary" type="submit" disabled={salvandoProduto}>{salvandoProduto?"Criando...":"Criar e vincular"}</button>
          </div>
        </form>
      </div>
    </div>}
  </main>
}
