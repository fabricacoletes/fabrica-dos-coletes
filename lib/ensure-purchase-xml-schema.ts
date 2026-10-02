import { db } from "@/lib/db";

let ready=false;

export async function ensurePurchaseXmlSchema(){
  if(ready)return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS compras_xml (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      chave_acesso TEXT UNIQUE,
      numero_nfe TEXT,
      serie TEXT,
      data_emissao TIMESTAMPTZ,
      fornecedor_cnpj TEXT,
      fornecedor_nome TEXT,
      fornecedor_id UUID REFERENCES fornecedores(id) ON DELETE SET NULL,
      valor_total NUMERIC(12,2) DEFAULT 0,
      xml_nome TEXT,
      xml_path TEXT,
      status TEXT NOT NULL DEFAULT 'AGUARDANDO_CONFERENCIA',
      importado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      confirmado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      importado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      confirmado_em TIMESTAMPTZ
    );

    ALTER TABLE compras_xml ADD COLUMN IF NOT EXISTS fornecedor_dados JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS compras_xml_itens (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      compra_xml_id UUID NOT NULL REFERENCES compras_xml(id) ON DELETE CASCADE,
      codigo_fornecedor TEXT,
      descricao_fornecedor TEXT NOT NULL,
      ncm TEXT,
      cfop TEXT,
      unidade TEXT,
      quantidade NUMERIC(12,3) NOT NULL,
      valor_unitario NUMERIC(12,4) NOT NULL,
      valor_total NUMERIC(12,2) NOT NULL,
      produto_sugerido_id UUID REFERENCES produtos(id) ON DELETE SET NULL,
      produto_confirmado_id UUID REFERENCES produtos(id) ON DELETE SET NULL,
      confianca_sugestao NUMERIC(5,2),
      entrada_estoque_confirmada BOOLEAN NOT NULL DEFAULT false
    );

    CREATE INDEX IF NOT EXISTS idx_compras_xml_status ON compras_xml(status);
    CREATE INDEX IF NOT EXISTS idx_compras_xml_fornecedor_id ON compras_xml(fornecedor_id);
    CREATE INDEX IF NOT EXISTS idx_compras_xml_itens_compra ON compras_xml_itens(compra_xml_id);
  `);

  ready=true;
}
