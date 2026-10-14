import assert from "node:assert/strict";
import pg from "pg";
const pool=new pg.Pool({host:process.env.PGHOST??"localhost",port:Number(process.env.PGPORT??5432),user:process.env.PGUSER??"postgres",password:process.env.PGPASSWORD??"postgres",database:process.env.PGDATABASE??"homologacao_ci",max:4});
const schema="ci_concorrencia_whatsapp";
async function registrar(messageId,processId,delay=false){
 const client=await pool.connect();
 try{
  await client.query("BEGIN");
  // A mesma trava usada pela API antes de consultar o historico.
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1::text))",[messageId]);
  const existing=await client.query(`SELECT id FROM "${schema}".pagamentos_mensagens WHERE mensagem_id=$1 LIMIT 1`,[messageId]);
  if(existing.rowCount){await client.query("ROLLBACK");return "DUPLICADO";}
  if(delay)await client.query("SELECT pg_sleep(0.25)");
  await client.query(`INSERT INTO "${schema}".pagamentos_mensagens (mensagem_id,processo_id) VALUES ($1,$2)`,[messageId,processId]);
  await client.query("COMMIT");
  return "REGISTRADO";
 }catch(err){await client.query("ROLLBACK");throw err}finally{client.release()}
}
try{
 await pool.query(`CREATE SCHEMA "${schema}"`);
 await pool.query(`CREATE TABLE "${schema}".pagamentos_mensagens (id bigserial PRIMARY KEY,mensagem_id text NOT NULL,processo_id text NOT NULL)`);
 const outcomes=await Promise.all([registrar("meta-msg-teste-001","pedido-A",true),registrar("meta-msg-teste-001","pedido-B")]);
 assert.deepEqual(outcomes.sort(),["DUPLICADO","REGISTRADO"]);
 const count=await pool.query(`SELECT count(*)::int AS total FROM "${schema}".pagamentos_mensagens WHERE mensagem_id=$1`,["meta-msg-teste-001"]);
 assert.equal(count.rows[0].total,1);
 assert.equal(await registrar("meta-msg-teste-001","pedido-C"),"DUPLICADO");
 assert.equal(await registrar("meta-msg-teste-002","pedido-C"),"REGISTRADO");
 console.log("POSTGRES_CONCORRENCIA_WHATSAPP: SUCCESS - duplo registro simultaneo bloqueado e mensagem distinta permitida");
}finally{
 await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
 await pool.end();
}
