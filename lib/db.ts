import { Pool } from "pg";

// Homologação é fail-closed: nunca conectar sem projeto Railway correto
// e sem URL do PostgreSQL específico deste projeto. Não usar credenciais
// nem referências do projeto operacional.
if(process.env.HOMOLOGACAO_ISOLADA!=="SIM" ||
   process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885" ||
   !process.env.DATABASE_URL){
 throw new Error("AMBIENTE_HOMOLOGACAO_NAO_ISOLADO");
}

const globalForDb = globalThis as unknown as { pool?: Pool };

export const db =
  globalForDb.pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined,
    max: 10,
  });

if (process.env.NODE_ENV !== "production") globalForDb.pool = db;
