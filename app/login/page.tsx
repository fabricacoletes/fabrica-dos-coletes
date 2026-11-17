"use client";

import { FormEvent, useState } from "react";
import CompanyLogo from "@/components/ui/CompanyLogo";

export default function LoginPage() {
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);

  async function entrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErro("");
    setCarregando(true);

    const form = new FormData(event.currentTarget);
    const usuario = String(form.get("usuario") ?? "");
    const senha = String(form.get("senha") ?? "");

    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuario, senha }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      setErro(data.erro ?? "Não foi possível entrar.");
      setCarregando(false);
      return;
    }

    window.location.href = "/";
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-logo-wrap"><CompanyLogo className="login-company-logo"/></div>
        <h1>Acesso ao sistema</h1>
        <p className="muted">Entre com seu usuário e senha.</p>

        <form onSubmit={entrar} className="login-form">
          <label>
            Usuário
            <input name="usuario" autoComplete="username" autoFocus required />
          </label>

          <label>
            Senha
            <input name="senha" type="password" autoComplete="current-password" required />
          </label>

          {erro ? <div className="login-error">{erro}</div> : null}

          <button type="submit" disabled={carregando} data-ui-action="neutral">
            {carregando ? "Entrando..." : "Entrar"}
          </button>
        </form>
      </section>
    </main>
  );
}

