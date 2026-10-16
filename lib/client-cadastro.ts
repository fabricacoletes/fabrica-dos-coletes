import {db} from "@/lib/db";
import {formatPhone} from "@/lib/phone";
import {nomeOuNull,normalizarNomeCadastro} from "@/lib/commercial-name";

let ready=false;
export async function ensureClientCadastroSchema(){
 if(ready)return;
 await db.query(`
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS tipo_pessoa text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cpf_cnpj text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS telefone text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS whatsapp text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS equipe_empresa text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS endereco_tipo text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cep text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS logradouro text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS numero text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS complemento text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS bairro text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cidade text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS uf text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS observacoes text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS foto_url text;
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS criado_em timestamptz NOT NULL DEFAULT now();
 ALTER TABLE clientes ADD COLUMN IF NOT EXISTS atualizado_em timestamptz;
 `);
 ready=true;
}
export function camposCadastroCliente(body:any):Record<string,unknown>{
 return {
  tipo_pessoa:body.tipo_pessoa||null,nome:normalizarNomeCadastro(body.nome),cpf_cnpj:body.cpf_cnpj||null,
  telefone:body.telefone?formatPhone(body.telefone):null,whatsapp:body.whatsapp?formatPhone(body.whatsapp):null,
  equipe_empresa:nomeOuNull(body.equipe_empresa),endereco_tipo:body.endereco_tipo||null,cep:body.cep||null,
  logradouro:body.logradouro||null,numero:body.numero||null,complemento:body.complemento||null,bairro:body.bairro||null,
  cidade:body.cidade||null,uf:body.uf||null,observacoes:body.observacoes||null,foto_url:body.foto_url||null,ativo:body.ativo!==false
 };
}
