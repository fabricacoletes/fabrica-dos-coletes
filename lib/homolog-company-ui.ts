import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const companyFixtureMap="homolog_empresa_ui118";
export const validCompanyFixtureTable=(name:unknown):name is string=>typeof name==="string"&&/^homolog_empresa_118_[a-f0-9]{32}$/.test(name);
type Queryable={query:(sql:string,values?:any[])=>Promise<any>};
export async function companyFixtureTarget(request:Request|undefined,userId:string):Promise<{table?:string;error?:{status:number;message:string}}>{
 const mode=request?new URL(request.url).searchParams.get("homologacao"):null;
 if(mode===null)return{};
 if(mode!=="UI118")return{error:{status:400,message:"Modo de homologação inválido. Nenhum dado foi alterado."}};
 if(!financeiroUI71Isolado())return{error:{status:403,message:"Teste de empresa permitido somente na homologação isolada."}};
 const present=(await db.query("SELECT to_regclass('public.homolog_empresa_ui118') AS name")).rows[0]?.name;
 if(!present)return{error:{status:404,message:"Prepare primeiro o cadastro fictício UI118."}};
 const table=(await db.query("SELECT tabela FROM public.homolog_empresa_ui118 WHERE usuario_id=$1",[userId])).rows[0]?.tabela;
 if(!table)return{error:{status:404,message:"Prepare primeiro o cadastro fictício UI118."}};
 if(!validCompanyFixtureTable(table))return{error:{status:409,message:"Identidade do cadastro fictício inválida; nenhuma escrita permitida."}};
 const marker=(await db.query("SELECT obj_description(to_regclass($1),'pg_class') AS marker",["public."+table])).rows[0]?.marker;
 if(marker!=="HOMOLOG_UI118:"+userId)return{error:{status:409,message:"O cadastro fictício foi removido ou sua identidade mudou."}};
 return{table};
}
export function companyQueryTarget(client:Queryable,table?:string):Queryable{
 if(table&&!validCompanyFixtureTable(table))throw Error("Tabela fictícia inválida.");
 return{query:(sql,values)=>client.query(table?sql.replaceAll("empresa_configuracao",`public."${table}"`):sql,values)};
}
