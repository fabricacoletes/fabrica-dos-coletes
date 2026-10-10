import {db} from "@/lib/db";
// Delay only the authenticated operator's disposable UI52 A fixture, in this exact sandbox.
export async function aguardarFixtureModal(id:string,userId:string){
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return;
 const p=(await db.query("SELECT origem,vendedor_id FROM processos WHERE id=$1",[id])).rows[0];
 if(p?.origem==="HOMOLOG_UI52_A:"+userId&&p.vendedor_id===userId)await new Promise(resolve=>setTimeout(resolve,5000));
}
