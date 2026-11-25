"use client";

import { useState } from "react";
import { fiscalSolicitacoes } from "@/lib/fiscal/preparacao";

export default function FiscalPreparacao() {
  const [aviso, setAviso] = useState("");

  async function copiar(texto: string, destinatario: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso(`Texto para ${destinatario} copiado.`);
    } catch {
      setAviso("Não foi possível copiar automaticamente. Selecione e copie o texto exibido abaixo.");
    }
  }

  return <section className="card" aria-labelledby="preparacao-fiscal" style={{ marginBottom: 24 }}>
    <h2 id="preparacao-fiscal">O que falta para emitir pelo ERP</h2>
    <p>Emissor atual informado: <strong>Última Gestão</strong>. Continue emitindo por ele enquanto preparamos a integração. Criar um rascunho aqui não emite uma nota fiscal.</p>
    <ol style={{ paddingLeft: 22, lineHeight: 1.7 }}>
      <li><strong>Confirmar a integração:</strong> aguardamos a documentação da API e as condições do plano com o suporte do Última Gestão.</li>
      <li><strong>Validar os impostos:</strong> precisamos das regras da empresa e dos produtos fornecidas pela contabilidade. Os códigos e as alíquotas não serão preenchidos por suposição.</li>
      <li><strong>Configurar certificado e numeração:</strong> confirmar tipo, validade, série e controle dos números antes de conectar a emissão.</li>
      <li><strong>Testar e liberar:</strong> implementar a integração, testar em homologação (sem validade fiscal), conferir XML e DANFE e validar com a contabilidade antes de habilitar produção.</li>
    </ol>
    <p className="muted">Homologação é o ambiente de testes. Produção é o ambiente em que notas autorizadas têm validade fiscal. A emissão pelo ERP ainda está pendente.</p>
    <h3>Mensagens prontas para solicitar as informações</h3>
    <p>Abra a mensagem, copie e envie ao destinatário indicado. Nenhuma mensagem é enviada automaticamente.</p>
    {fiscalSolicitacoes.map(solicitacao => <details key={solicitacao.id} style={{ marginTop: 14, borderTop: "1px solid var(--border, #ddd)", paddingTop: 12 }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Para: {solicitacao.destinatario}</summary>
      <p>{solicitacao.resumo}</p>
      <button type="button" className="button-secondary" onClick={() => copiar(solicitacao.texto, solicitacao.destinatario)}>Copiar mensagem</button>
      <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "inherit", fontSize: "inherit", lineHeight: 1.6, userSelect: "text" }}>{solicitacao.texto}</pre>
    </details>)}
    <p role="status" aria-live="polite">{aviso}</p>
    <p className="muted">Senhas, certificados e tokens devem ser configurados por um canal seguro quando a integração estiver definida.</p>
  </section>;
}
