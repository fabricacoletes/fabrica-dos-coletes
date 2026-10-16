import {SQL} from "bun";
if(Bun.env.RAILWAY_PROJECT_ID!=="0eca9c65-548e-4363-85eb-4cb19edc7d7a"||Bun.env.RAILWAY_ENVIRONMENT_ID!=="aa8a3446-da13-45e0-9f38-886743a0308a")throw Error("Ambiente não autorizado");
const sql=new SQL(Bun.env.DATABASE_URL);
try{await sql.begin(async tx=>{
await tx.unsafe("ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS telefone TEXT; ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS whatsapp TEXT; ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS email TEXT; ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS foto_url TEXT; ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS criado_em TIMESTAMPTZ DEFAULT now(); ALTER TABLE vendedores ADD COLUMN IF NOT EXISTS atualizado_em TIMESTAMPTZ DEFAULT now()");
await tx.unsafe("SELECT id,usuario,nome,telefone,whatsapp,email,foto_url,ativo,criado_em,atualizado_em FROM vendedores");
console.log("COLUNAS_VENDEDORES_ISOLADO_OK");
});}finally{await sql.close();}
