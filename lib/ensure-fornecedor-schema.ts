import {db} from "@/lib/db";
let ready=false;
export async function ensureFornecedorSchema(){
 if(ready)return;
 await db.query(`
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS nome_fantasia text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS cpf_cnpj text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS telefone text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS whatsapp text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS email text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS contato text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS cep text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS logradouro text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS numero text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS complemento text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS bairro text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS cidade text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS uf text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS tipo text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS observacoes text;
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS criado_em timestamptz NOT NULL DEFAULT now();
 ALTER TABLE fornecedores ADD COLUMN IF NOT EXISTS atualizado_em timestamptz;
 `);
 ready=true;
}
