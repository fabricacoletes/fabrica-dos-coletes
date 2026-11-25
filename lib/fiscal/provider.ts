export type FiscalEnvironment = "HOMOLOGACAO" | "PRODUCAO";

export type FiscalDocumentPayload = {
  documentoId: string;
  tipo: "NFE";
  emitente: Record<string, unknown>;
  destinatario: Record<string, unknown>;
  itens: Array<Record<string, unknown>>;
  dadosFiscais: Record<string, unknown>;
  valorTotal: number;
};

export type FiscalTransmitResult = {
  status: "AUTORIZADA" | "PROCESSANDO" | "REJEITADA";
  numeroExterno?: string | null;
  chaveAcesso?: string | null;
  protocolo?: string | null;
  xml?: Buffer | null;
  danfe?: Buffer | null;
  mensagem?: string | null;
};

export interface FiscalProvider {
  name: string;
  transmit(payload: FiscalDocumentPayload): Promise<FiscalTransmitResult>;
  cancel(args: {
    chaveAcesso: string;
    protocolo?: string | null;
    justificativa: string;
  }): Promise<{ ok: boolean; mensagem?: string | null }>;
}

class GenericFiscalProvider implements FiscalProvider {
  name = "GENERIC";

  async transmit(): Promise<FiscalTransmitResult> {
    throw new Error("Nenhum provedor fiscal está conectado. Configure uma integração antes de transmitir a NF-e.");
  }

  async cancel(_args: {
    chaveAcesso: string;
    protocolo?: string | null;
    justificativa: string;
  }): Promise<{ ok: boolean; mensagem?: string | null }> {
    throw new Error("Nenhum provedor fiscal está conectado. Configure uma integração antes de cancelar a NF-e.");
  }
}

export function getFiscalProvider(provedor: string): FiscalProvider {
  switch (provedor.toUpperCase()) {
    default:
      return new GenericFiscalProvider();
  }
}

// A saved flag alone is not evidence that an emission adapter exists.
export function fiscalConnectionStatus(config: { provedor?: string | null; conectado?: boolean } = {}) {
  const integracao_disponivel = getFiscalProvider(config.provedor ?? "GENERIC").name !== "GENERIC";
  return { ...config, integracao_disponivel, conectado: config.conectado === true && integracao_disponivel };
}

