"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/ui/AppShell";
import ActionsMenu from "@/components/ui/ActionsMenu";

type Cliente = {
  id: string;
  tipo_pessoa: string | null;
  nome: string;
  cpf_cnpj: string | null;
  email: string | null;
  telefone: string | null;
  whatsapp: string | null;
  equipe_empresa: string | null;
  vendedor_padrao_id: string | null;
  vendedor_nome: string | null;
  endereco_tipo: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  observacoes: string | null;
  foto_url: string | null;
  recebe_campanhas: boolean;
  ativo: boolean;
  criado_em: string;
};

type Vendedor = { id: string; nome: string };

const vazio = {
  tipo_pessoa: "PF",
  nome: "",
  cpf_cnpj: "",
  email: "",
  telefone: "",
  whatsapp: "",
  equipe_empresa: "",
  vendedor_padrao_id: "",
  endereco_tipo: "COMERCIAL",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "BA",
  observacoes: "",
  foto_url: "",
  recebe_campanhas: true,
  ativo: true,
};

export default function ClientesPage() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [busca, setBusca] = useState("");
  const [modal, setModal] = useState<"novo" | "editar" | "visualizar" | null>(null);
  const [form, setForm] = useState<any>(vazio);
  const [selecionado, setSelecionado] = useState<Cliente | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  async function carregar() {
    const response = await fetch("/api/clientes", { cache: "no-store" });
    const data = await response.json();
    setClientes(data.clientes ?? []);
    setVendedores(data.vendedores ?? []);
  }

  useEffect(() => { carregar(); }, []);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter((c) =>
      [c.nome, c.cpf_cnpj, c.whatsapp, c.equipe_empresa]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [clientes, busca]);

  function abrirNovo() {
    setForm(vazio);
    setSelecionado(null);
    setErro("");
    setModal("novo");
  }

  function abrirEditar(c: Cliente) {
    setSelecionado(c);
    setErro("");
    setForm({
      tipo_pessoa: c.tipo_pessoa ?? "PF",
      nome: c.nome ?? "",
      cpf_cnpj: c.cpf_cnpj ?? "",
      email: c.email ?? "",
      telefone: c.telefone ?? "",
      whatsapp: c.whatsapp ?? "",
      equipe_empresa: c.equipe_empresa ?? "",
      vendedor_padrao_id: c.vendedor_padrao_id ?? "",
      endereco_tipo: c.endereco_tipo ?? "COMERCIAL",
      cep: c.cep ?? "",
      logradouro: c.logradouro ?? "",
      numero: c.numero ?? "",
      complemento: c.complemento ?? "",
      bairro: c.bairro ?? "",
      cidade: c.cidade ?? "",
      uf: c.uf ?? "BA",
      observacoes: c.observacoes ?? "",
      foto_url: c.foto_url ?? "",
      recebe_campanhas: c.recebe_campanhas,
      ativo: c.ativo,
    });
    setModal("editar");
  }

  function abrirVisualizar(c: Cliente) {
    setSelecionado(c);
    setModal("visualizar");
  }

  async function salvar(event: FormEvent) {
    event.preventDefault();
    setSalvando(true);
    setErro("");

    const url = modal === "editar" && selecionado
      ? `/api/clientes/${selecionado.id}`
      : "/api/clientes";

    const response = await fetch(url, {
      method: modal === "editar" ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setErro(data.erro ?? "Não foi possível salvar.");
      setSalvando(false);
      return;
    }

    setModal(null);
    setSalvando(false);
    await carregar();
  }

  async function atualizarRapido(id:string,payload:Record<string,unknown>){
    const response=await fetch("/api/clientes/"+id,{
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(payload)
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok){
      alert(data.erro??"Não foi possível atualizar o cliente.");
      return false;
    }
    await carregar();
    return true;
  }

  function linkWhatsapp(numero?:string|null){
    const raw=String(numero||"").replace(/\D/g,"");
    if(!raw)return null;
    return "https://wa.me/"+(raw.startsWith("55")?raw:"55"+raw);
  }

  async function excluir(c: Cliente) {
    const response = await fetch(`/api/clientes/${c.id}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      alert(data.erro ?? "Não foi possível excluir.");
      return;
    }
    await carregar();
  }

  async function buscarCep() {
    const cep = String(form.cep || "").replace(/\D/g, "");
    if (cep.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const d = await r.json();
      if (!d.erro) {
        setForm((f: any) => ({
          ...f,
          logradouro: d.logradouro ?? f.logradouro,
          bairro: d.bairro ?? f.bairro,
          cidade: d.localidade ?? f.cidade,
          uf: d.uf ?? f.uf,
        }));
      }
    } catch {}
  }

  return (
    <AppShell title="Painel de Controle">
    <main className="content standalone bs-page">
      <div className="page-head bs-page-head">
        <div>
          <h1>Clientes</h1>
          <p className="muted">Cadastro e consulta de clientes.</p>
        </div>
        <button className="primary" onClick={abrirNovo}>+ Novo Cliente</button>
      </div>

      <div className="summary-strip">
        <div><span>Total de Clientes</span><strong>{clientes.length}</strong></div>
        <div><span>Ativos</span><strong>{clientes.filter(c=>c.ativo).length}</strong></div>
        <div><span>Inativos</span><strong>{clientes.filter(c=>!c.ativo).length}</strong></div>
        <div><span>Recebem Campanhas</span><strong>{clientes.filter(c=>c.recebe_campanhas).length}</strong></div>
      </div>

      <div className="toolbar">
        <input
          className="search"
          placeholder="Buscar por nome, documento, WhatsApp ou equipe..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      
      <button type="button" className="button-secondary filter-clear" onClick={()=>setBusca("")}>Limpar</button>
      <button type="button" className="primary filter-search" onClick={()=>setBusca(busca.trim())}>Buscar</button>
    </div>

      <div className="table-wrap mobile-cards-table">
        <table className="data-table">
          <thead>
            <tr>
              <th>Nome</th><th>Tipo</th><th>Documento</th><th>WhatsApp</th>
              <th>Equipe / Empresa</th><th>Vendedor</th><th>Situação</th><th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {filtrados.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.nome}</strong></td>
                <td>{c.tipo_pessoa || "-"}</td>
                <td>{c.cpf_cnpj || "-"}</td>
                <td>{c.whatsapp || "-"}</td>
                <td>{c.equipe_empresa || "-"}</td>
                <td>
                  <select
                    value={c.vendedor_padrao_id||""}
                    onChange={e=>atualizarRapido(c.id,{vendedor_padrao_id:e.target.value||null})}
                    aria-label={"Vendedor responsável de "+c.nome}
                  >
                    <option value="">Sem vendedor</option>
                    {vendedores.map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}
                  </select>
                </td>
                <td>
                  <select
                    value={c.ativo?"ATIVO":"INATIVO"}
                    onChange={e=>atualizarRapido(c.id,{ativo:e.target.value==="ATIVO"})}
                    className={c.ativo?"badge ok":"badge off"}
                    aria-label={"Situação de "+c.nome}
                  >
                    <option value="ATIVO">Ativo</option>
                    <option value="INATIVO">Inativo</option>
                  </select>
                </td>
                <td className="actions">
                  <div className="bp-actions-cell">
                    <ActionsMenu items={[
                      ...(c.ativo&&linkWhatsapp(c.whatsapp)?[{label:"Abrir What's App",icon:"open" as const,onClick:()=>window.open(linkWhatsapp(c.whatsapp)!,"_blank","noopener,noreferrer")}]:[]),
                      {label:"Editar",icon:"edit",tone:"primary",onClick:()=>abrirEditar(c)},
                      {label:"Excluir",icon:"delete",tone:"danger",confirmTitle:"Confirmar Exclusão",confirmMessage:'Tem certeza que deseja excluir o cliente "'+c.nome+'"? Esta ação excluirá o cadastro do cliente e não pode ser desfeita.',onClick:()=>excluir(c)}
                    ]}/>
                  </div>
                </td>
              </tr>
            ))}
            {!filtrados.length && <tr><td colSpan={8} className="empty">Nenhum cliente encontrado.</td></tr>}
          </tbody>
        </table>
      </div>

      {(modal === "novo" || modal === "editar") && (
        <div className="modal-backdrop" onMouseDown={() => setModal(null)}>
          <div className="modal large" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>{modal === "novo" ? "Cadastrar cliente" : "Editar cliente"}</h2>
              <button onClick={() => setModal(null)}>✕</button>
            </div>
            <form onSubmit={salvar}>
              <h3>Dados gerais</h3>
              <div className="form-grid">
                <label>Tipo
                  <select value={form.tipo_pessoa} onChange={(e)=>setForm({...form,tipo_pessoa:e.target.value})}>
                    <option value="PF">Pessoa Física</option>
                    <option value="PJ">Pessoa Jurídica</option>
                  </select>
                </label>
                <label className="span2">Nome *
                  <input required value={form.nome} onChange={(e)=>setForm({...form,nome:e.target.value})}/>
                </label>
                <label>CPF / CNPJ
                  <input value={form.cpf_cnpj} onChange={(e)=>setForm({...form,cpf_cnpj:e.target.value})}/>
                </label>
                <label>E-mail
                  <input type="email" value={form.email} onChange={(e)=>setForm({...form,email:e.target.value})}/>
                </label>
                <label>Telefone
                  <input value={form.telefone} onChange={(e)=>setForm({...form,telefone:e.target.value})}/>
                </label>
                <label>Celular / WhatsApp
                  <input value={form.whatsapp} onChange={(e)=>setForm({...form,whatsapp:e.target.value})}/>
                </label>
                <label>Equipe / Empresa
                  <input value={form.equipe_empresa} onChange={(e)=>setForm({...form,equipe_empresa:e.target.value})}/>
                </label>
                <label>Vendedor responsável
                  <select value={form.vendedor_padrao_id} onChange={(e)=>setForm({...form,vendedor_padrao_id:e.target.value})}>
                    <option value="">Sem vendedor padrão</option>
                    {vendedores.map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}
                  </select>
                </label>
                <label className="span2">Foto do Cliente (URL)
                  <input placeholder="https://..." value={form.foto_url} onChange={(e)=>setForm({...form,foto_url:e.target.value})}/>
                </label>
              </div>

              <h3>Endereço</h3>
              <div className="form-grid">
                <label>Tipo
                  <select value={form.endereco_tipo} onChange={(e)=>setForm({...form,endereco_tipo:e.target.value})}>
                    <option value="COMERCIAL">Comercial</option>
                    <option value="RESIDENCIAL">Residencial</option>
                  </select>
                </label>
                <label>CEP
                  <input value={form.cep} onBlur={buscarCep} onChange={(e)=>setForm({...form,cep:e.target.value})}/>
                </label>
                <label className="span2">Logradouro
                  <input value={form.logradouro} onChange={(e)=>setForm({...form,logradouro:e.target.value})}/>
                </label>
                <label>Número
                  <input value={form.numero} onChange={(e)=>setForm({...form,numero:e.target.value})}/>
                </label>
                <label>Complemento
                  <input value={form.complemento} onChange={(e)=>setForm({...form,complemento:e.target.value})}/>
                </label>
                <label>Bairro
                  <input value={form.bairro} onChange={(e)=>setForm({...form,bairro:e.target.value})}/>
                </label>
                <label>Cidade
                  <input value={form.cidade} onChange={(e)=>setForm({...form,cidade:e.target.value})}/>
                </label>
                <label>UF
                  <input maxLength={2} value={form.uf} onChange={(e)=>setForm({...form,uf:e.target.value.toUpperCase()})}/>
                </label>
              </div>

              <h3>Observações</h3>
              <textarea rows={4} value={form.observacoes} onChange={(e)=>setForm({...form,observacoes:e.target.value})}/>

              <div className="checks">
                <label><input type="checkbox" checked={form.ativo} onChange={(e)=>setForm({...form,ativo:e.target.checked})}/> Ativo</label>
                <label><input type="checkbox" checked={form.recebe_campanhas} onChange={(e)=>setForm({...form,recebe_campanhas:e.target.checked})}/> Recebe campanhas</label>
              </div>

              {erro && <div className="login-error">{erro}</div>}
              <div className="modal-footer">
                <button type="button" onClick={()=>setModal(null)}>Cancelar</button>
                <button className="primary" type="submit" disabled={salvando}>{salvando ? "Salvando..." : "Salvar"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === "visualizar" && selecionado && (
        <div className="modal-backdrop" onMouseDown={() => setModal(null)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>{selecionado.nome}</h2>
              <button onClick={() => setModal(null)}>✕</button>
            </div>
            <div className="detail-grid">
              <div><span>Tipo</span><strong>{selecionado.tipo_pessoa || "-"}</strong></div>
              <div><span>Documento</span><strong>{selecionado.cpf_cnpj || "-"}</strong></div>
              <div><span>WhatsApp</span><strong>{selecionado.whatsapp || "-"}</strong></div>
              <div><span>Equipe / Empresa</span><strong>{selecionado.equipe_empresa || "-"}</strong></div>
              <div><span>Vendedor</span><strong>{selecionado.vendedor_nome || "-"}</strong></div>
              <div><span>Foto</span><strong>{selecionado.foto_url ? "Cadastrada" : "-"}</strong></div>
            </div>
            <p><strong>Endereço:</strong> {[selecionado.logradouro, selecionado.numero, selecionado.bairro, selecionado.cidade, selecionado.uf].filter(Boolean).join(", ") || "-"}</p>
            <p><strong>Observações:</strong> {selecionado.observacoes || "-"}</p>
            <div className="modal-footer"><button onClick={()=>setModal(null)}>Fechar</button></div>
          </div>
        </div>
      )}
    </main>
    </AppShell>
  );
}
