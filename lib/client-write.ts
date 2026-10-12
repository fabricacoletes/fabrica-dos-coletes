import {db} from "@/lib/db";
// Bound row-lock waits, and keep multi-field changes in one atomic statement.
export async function escreverCliente(sql:string,values:unknown[]){
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='3s'");
  const result=await client.query(sql,values);
  await client.query("COMMIT");
  return result;
 }catch(e){await client.query("ROLLBACK");throw e}finally{client.release()}
}
export function erroGravacaoCliente(error:unknown){
 const code=(error as {code?:string})?.code;
 if(code==="55P03"||code==="40P01")return Response.json({ok:false,erro:"Cadastro em atualização. Aguarde e tente novamente."},{status:503});
 if(code==="23503")return Response.json({ok:false,erro:"Referência vinculada indisponível. Atualize o cadastro e tente novamente."},{status:409});
 return Response.json({ok:false,erro:"Não foi possível alterar o cadastro."},{status:500});
}
