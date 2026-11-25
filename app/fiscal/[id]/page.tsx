"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";

import AppShell from "@/components/ui/AppShell";
type Item = {
  id:string; descricao:string; quantidade:string|number; valor_unitario:string|number;
  subtotal:string|number; ncm:string|null; cfop:string|null; cst_csosn:string|null;
  dados_fiscais:any;
};

export default function FiscalDetalhePage(){
  const params=useParams<{id:string}>();
  const id=params.id;
  const [doc,setDoc]=useState<any>(null);
  const [itens,setItens]=useState<Item[]>([]);
  const [destinatario,setDestinatario]=useState<any>({});
  const [config,setConfig]=useState<any>({});
  const [erro,setErro]=useState("");
  const [mensagem,setMensagem]=useState("");
  const [salvando,setSalvando]=useState(false);

  async function carregar(){
    const r=await fetch("/api/fiscal/"+id,{cache:"no-store"});
    const d=await r.json();
    if(!r.ok){setErro(d.erro??"Não foi possível carregar.");return}
    setDoc(d.documento);
    setItens(d.itens??[]);
    setDestinatario(d.documento?.dados_destinatario??{});
    setConfig(d.configuracao??{});
  }

  useEffect(()=>{if(id)carregar()},[id]);

  function alterarItem(index:number,campo:keyof Item,valor:any){
    setItens(lista=>{
      const nova=[...lista];
      const atual={...nova[index],[campo]:valor};
      if(campo==="quantidade"||campo==="valor_unitario"){
        atual.subtotal=Number(atual.quantidade||0)*Number(atual.valor_unitario||0);
      }
      nova[index]=atual;
      return nova;
    });
  }

  async function salvar(e:FormEvent){
    e.preventDefault();setSalvando(true);setErro("");setMensagem("");
    const r=await fetch("/api/fiscal/"+id,{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({dados_destinatario:destinatario,itens})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){setErro(d.erro??"Não foi possível salvar.");setSalvando(false);return}
    setMensagem("Rascunho fiscal atualizado.");
    setSalvando(false);
    await carregar();
  }

  async function transmitir(){
    const r=await fetch("/api/fiscal/"+id+"/transmitir",{method:"POST"});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      const faltas=Array.isArray(d.faltas)?"\n\n"+d.faltas.join("\n"):"";
      alert((d.erro??"Não foi possível transmitir.")+faltas);
      return;
    }
    await carregar();
  }

  if(!doc)return <AppShell title="Painel de Controle"><main className="content standalone bs-page"><p>{erro||"Carregando..."}</p></main></AppShell>;

  return <AppShell title="Painel de Controle"><main className="content standalone">
    <div className="page-head bs-page-head">
      <div>
        <a href="/fiscal">← Voltar ao Fiscal</a>
        <h1 style={{marginTop:10}}>NF-e — Pedido #{doc.processo_numero}</h1>
        <p className="muted">Status: {doc.status} · Provedor: {doc.provedor}</p>
      </div>
      <div>
        {doc.status==="RASCUNHO"?<button className="primary" disabled={!config.conectado} onClick={transmitir} data-ui-action="neutral">Transmitir NF-e</button>:null}
      </div>
    </div>

    {!config.conectado&&<div className="card" style={{marginBottom:20}}>
      <strong>Transmissão bloqueada.</strong>
      <p className="muted">Este documento é um rascunho. A integração de emissão ainda precisa ser implementada e testada antes de emitir notas pelo ERP. Continue emitindo pelo sistema atual.</p>
    </div>}

    <form onSubmit={salvar}>
      <div className="card">
        <h2>Destinatário</h2>
        <div className="form-grid">
          <label className="span2">Nome
            <input value={destinatario.nome??""} onChange={e=>setDestinatario({...destinatario,nome:e.target.value})}/>
          </label>
          <label>CPF / CNPJ
            <input value={destinatario.documento??""} onChange={e=>setDestinatario({...destinatario,documento:e.target.value})}/>
          </label>
          <label>E-mail
            <input value={destinatario.email??""} onChange={e=>setDestinatario({...destinatario,email:e.target.value})}/>
          </label>
          <label>Telefone
            <input value={destinatario.telefone??""} onChange={e=>setDestinatario({...destinatario,telefone:e.target.value})}/>
          </label>
          <label>CEP
            <input value={destinatario.endereco?.cep??""} onChange={e=>setDestinatario({...destinatario,endereco:{...(destinatario.endereco??{}),cep:e.target.value}})}/>
          </label>
          <label className="span2">Logradouro
            <input value={destinatario.endereco?.logradouro??""} onChange={e=>setDestinatario({...destinatario,endereco:{...(destinatario.endereco??{}),logradouro:e.target.value}})}/>
          </label>
          <label>Número
            <input value={destinatario.endereco?.numero??""} onChange={e=>setDestinatario({...destinatario,endereco:{...(destinatario.endereco??{}),numero:e.target.value}})}/>
          </label>
          <label>Bairro
            <input value={destinatario.endereco?.bairro??""} onChange={e=>setDestinatario({...destinatario,endereco:{...(destinatario.endereco??{}),bairro:e.target.value}})}/>
          </label>
          <label>Cidade
            <input value={destinatario.endereco?.cidade??""} onChange={e=>setDestinatario({...destinatario,endereco:{...(destinatario.endereco??{}),cidade:e.target.value}})}/>
          </label>
          <label>UF
            <input maxLength={2} value={destinatario.endereco?.uf??""} onChange={e=>setDestinatario({...destinatario,endereco:{...(destinatario.endereco??{}),uf:e.target.value.toUpperCase()}})}/>
          </label>
        </div>
      </div>

      <h2 style={{marginTop:28}}>Itens fiscais</h2>
      <div className="table-wrap mobile-cards-table"><table className="data-table"><thead><tr>
        <th>Descrição</th><th>Qtd.</th><th>V. unit.</th><th>Subtotal</th><th>NCM</th><th>CFOP</th><th>CST/CSOSN</th>
      </tr></thead><tbody>
        {itens.map((i,index)=><tr key={i.id}>
          <td><input value={i.descricao} onChange={e=>alterarItem(index,"descricao",e.target.value)}/></td>
          <td><input type="number" step="0.001" value={i.quantidade} onChange={e=>alterarItem(index,"quantidade",e.target.value)}/></td>
          <td><input type="number" step="0.01" value={i.valor_unitario} onChange={e=>alterarItem(index,"valor_unitario",e.target.value)}/></td>
          <td>{Number(i.subtotal||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
          <td><input value={i.ncm??""} onChange={e=>alterarItem(index,"ncm",e.target.value)}/></td>
          <td><input value={i.cfop??""} onChange={e=>alterarItem(index,"cfop",e.target.value)}/></td>
          <td><input value={i.cst_csosn??""} onChange={e=>alterarItem(index,"cst_csosn",e.target.value)}/></td>
        </tr>)}
      </tbody></table></div>

      {erro&&<div className="login-error" style={{marginTop:14}}>{erro}</div>}
      {mensagem&&<div className="badge ok" style={{marginTop:14}}>{mensagem}</div>}

      {doc.status==="RASCUNHO"?<div className="modal-footer">
        <button className="primary" type="submit" disabled={salvando} data-ui-action="neutral">{salvando?"Salvando...":"Salvar revisão"}</button>
      </div>:null}
    </form>
  </main></AppShell>
}


