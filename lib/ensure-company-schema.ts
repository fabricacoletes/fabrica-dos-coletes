import { db } from "@/lib/db";

let ready:Promise<void>|undefined;

export async function ensureCompanySchema() {
 if(!ready)ready=prepare().catch(error=>{ready=undefined;throw error});
 return ready;
}
async function prepare(){
 const client=await db.connect();
 let discard=false;
 try{
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='3s'");
  await client.query("SET LOCAL statement_timeout='10s'");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('empresa_configuracao_schema'))");
  await client.query(`
    CREATE TABLE IF NOT EXISTS empresa_configuracao (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      razao_social TEXT,
      nome_fantasia TEXT,
      cnpj TEXT,
      cep TEXT,
      logradouro TEXT,
      numero TEXT,
      complemento TEXT,
      bairro TEXT,
      cidade TEXT,
      uf TEXT,
      whatsapp TEXT,
      email TEXT,
      atualizado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );`);
  const columns=(await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='empresa_configuracao'")).rows.map(row=>row.column_name);
  if(!columns.includes("atualizado_por"))await client.query("ALTER TABLE empresa_configuracao ADD COLUMN atualizado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL");
  if(!columns.includes("atualizado_em"))await client.query("ALTER TABLE empresa_configuracao ADD COLUMN atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()");
  await client.query(`INSERT INTO empresa_configuracao (
      id, razao_social, nome_fantasia, cnpj, cep, logradouro, numero,
      complemento, bairro, cidade, uf, whatsapp, email
    ) VALUES (
      1,
      'Fil do Brasil Industria e Comercio LTDA',
      'Sttaf Sport - Fábrica dos Coletes',
      '52.261.915/0001-54',
      '41.338-700',
      'Estrada da Paciência',
      '55',
      'Loja Térreo',
      'Cajazeiras VIII',
      'Salvador',
      'BA',
      '+55 71 98831-3337',
      'fabrica.coletes@gmail.com'
    )
    ON CONFLICT (id) DO NOTHING;
  `);

  await client.query("COMMIT");
 }catch(error){try{await client.query("ROLLBACK")}catch{discard=true}throw error}
 finally{client.release(discard)}
}
