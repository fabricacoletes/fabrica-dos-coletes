import type {Pool,PoolClient} from "pg";
// Keep all related reads on one connection and one PostgreSQL snapshot.
// Rendering happens after COMMIT so Chromium never holds a database transaction.
export async function readQuoteSnapshot<T>(pool:Pick<Pool,"connect">,read:(client:PoolClient)=>Promise<T>):Promise<T>{
 const client=await pool.connect();
 let discard=false;
 try{
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await client.query("SET LOCAL statement_timeout='10s'");
  const value=await read(client);
  await client.query("COMMIT");
  return value;
 }catch(error){
  try{await client.query("ROLLBACK")}catch{discard=true}
  throw error;
 }
 finally{client.release(discard)}
}
