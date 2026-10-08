import { Pool } from "pg";

function verificarIsolamento(){
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM" ||
    process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885" ||
    !process.env.DATABASE_URL){
  throw new Error("AMBIENTE_HOMOLOGACAO_NAO_ISOLADO");
 }
}
const globalForDb=globalThis as unknown as {pool?:Pool};
export const db=globalForDb.pool??new Pool({
 connectionString:process.env.DATABASE_URL,
 ssl:process.env.NODE_ENV==="production"?{rejectUnauthorized:false}:undefined,max:10
});

// A verificação ocorre no uso efetivo, não na importação pelo compilador.
// Impede consultas a qualquer banco caso o projeto ou credencial não coincidam.
const executarQuery=db.query.bind(db);
const abrirConexao=db.connect.bind(db);
(db as any).query=(...args:any[])=>{verificarIsolamento();return (executarQuery as any)(...args);};
(db as any).connect=(...args:any[])=>{verificarIsolamento();return (abrirConexao as any)(...args);};
if(process.env.NODE_ENV!=="production")globalForDb.pool=db;
