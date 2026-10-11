import {db} from "@/lib/db";
let pending:Promise<void>|undefined;
export async function ensureHomologacaoCadastrosSchema(){
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM")return;
 if(process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")throw Error("Ambiente isolado obrigatório.");
 if(!pending)pending=(async()=>{
  const client=await db.connect();
  try{
   await client.query("BEGIN");
   await client.query("SELECT pg_advisory_xact_lock(hashtext('homolog-cadastros-schema'))");
   await client.query(`CREATE TABLE IF NOT EXISTS fornecedores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),nome_razao_social TEXT NOT NULL,
    nome_fantasia TEXT,cpf_cnpj TEXT,telefone TEXT,whatsapp TEXT,email TEXT,contato TEXT,
    cep TEXT,logradouro TEXT,numero TEXT,complemento TEXT,bairro TEXT,cidade TEXT,uf TEXT,
    tipo TEXT,observacoes TEXT,ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS telefone TEXT;
   ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS whatsapp TEXT;
   ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS email TEXT;
   ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS foto_url TEXT;
   ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS criado_em TIMESTAMPTZ NOT NULL DEFAULT now();
   ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now();
   CREATE TABLE IF NOT EXISTS public.contas_pagar (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fornecedor_id UUID REFERENCES public.fornecedores(id) ON DELETE SET NULL,
    descricao TEXT NOT NULL,valor NUMERIC(12,2) NOT NULL DEFAULT 0,
    vencimento DATE,status TEXT NOT NULL DEFAULT 'PENDENTE',
    valor_pago NUMERIC(12,2) NOT NULL DEFAULT 0,observacoes TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE IF NOT EXISTS public.contas_receber (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id UUID REFERENCES public.processos(id) ON DELETE SET NULL,
    cliente_id UUID REFERENCES public.clientes(id) ON DELETE SET NULL,
    descricao TEXT NOT NULL,valor NUMERIC(12,2) NOT NULL DEFAULT 0,
    vencimento DATE,status TEXT NOT NULL DEFAULT 'PENDENTE',
    origem TEXT NOT NULL DEFAULT 'MANUAL',valor_pago NUMERIC(12,2) NOT NULL DEFAULT 0,
    observacoes TEXT,cliente_nome_manual TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
   );`);
   await client.query("COMMIT");
  }catch(e){await client.query("ROLLBACK");throw e;}
  finally{client.release();}
 })().catch(e=>{pending=undefined;throw e;});
 await pending;
}
