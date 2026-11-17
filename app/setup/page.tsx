"use client";

import { FormEvent, useState } from "react";

export default function SetupPage() {
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErro("");
    setSalvando(true);

    const form = new FormData(event.currentTarget);
    const payload = {
      nome: String(form.get("nome") ?? ""),
      usuario: String(form.get("usuario") ?? ""),
      senha: String(form.get("senha") ?? ""),
    };

    const response = await fetch("/api/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      setErro(data.erro ?? "Não foi possível concluir a configuração.");
      setSalvando(false);
      return;
    }

    window.location.href = "/login";
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">Fábrica dos Coletes</div>
        <h1>Primeiro acesso</h1>
        <p className="muted">Crie o primeiro usuário do sistema. Esta tela deixa de funcionar depois do primeiro cadastro.</p>

        <form onSubmit={salvar} className="login-form">
          <label>
            Nome
            <input name="nome" defaultValue="Tainá Lopes" required />
          </label>
          <label>
            Usuário
            <input name="usuario" defaultValue="taina" required />
          </label>
          <label>
            Senha
            <input name="senha" type="password" autoComplete="new-password" required />
          </label>

          {erro ? <div className="login-error">{erro}</div> : null}

          <button type="submit" disabled={salvando} title={"Criar primeiro usuário"} data-ui-action="add">
            {salvando ? "Criando..." : "Criar usuário"}
          </button>
        </form>
      </section>
    </main>
  );
}

