import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import pg from "pg";

// Banco ficticio do GitHub Actions. Nunca usa banco ou conversa de producao.
assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(process.env.PGHOST,"localhost");
const compiled=ts.transpileModule(readFileSync("lib/whatsapp-quote-thread.ts","utf8"),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const exportsObj={};
vm.runInNewContext(compiled,{exports:exportsObj});
const {localizarConversaOrcamento}=exportsObj;
const pool=new pg.Pool();
const conn=await pool.connect();
const schema="ci_wa_pdf_"+randomUUID().replaceAll("-","").slice(0,16);
const bob=randomUUID(),outro=randomUUID();
const quatro=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
const threadBob=randomUUID(),threadSemCliente=randomUUID(),threadOutro=randomUUID();
let aprovados=0,criado=false;
async function verificar(descricao,processo,cliente,telefone,esperado){
 const encontrado=await localizarConversaOrcamento(conn,processo,cliente,telefone);
 assert.equal(encontrado?.id??null,esperado,descricao);
 aprovados++;console.log("OK_WHATSAPP_PDF_CLIENTE:",descricao);
}
try{
 await conn.query(`CREATE SCHEMA "${schema}"`);criado=true;
 await conn.query(`SET search_path TO "${schema}"`);
 await conn.query(`CREATE TABLE whatsapp_threads(
 id uuid PRIMARY KEY,wa_id text,phone_number_id text,cliente_id uuid,
 processo_id uuid,ativo boolean,ultima_mensagem_em timestamptz,atualizado_em timestamptz)`);
 await conn.query(`INSERT INTO whatsapp_threads
 (id,wa_id,phone_number_id,cliente_id,processo_id,ativo,ultima_mensagem_em)
 VALUES($1,'5571999998888','telefone-ficticio',$2,$3,true,now())`,[threadBob,bob,quatro[0]]);
 for(let i=0;i<quatro.length;i++){
  await verificar("Orcamento "+(i+1)+" do mesmo cliente",quatro[i],bob,"(71) 99999-8888",threadBob);
 }
 await verificar("Cliente encontrado mesmo sem telefone cadastrado",quatro[1],bob,"",threadBob);
 await verificar("Cliente diferente nao recebe documento do Bob",randomUUID(),outro,"5571999998888",null);
 await conn.query(`INSERT INTO whatsapp_threads(id,wa_id,cliente_id,ativo,ultima_mensagem_em)
 VALUES($1,'5571888887777',null,true,now()),($2,'5571777776666',$3,true,now())`,[threadSemCliente,threadOutro,outro]);
 await verificar("Telefone de thread ainda sem cliente vinculado",randomUUID(),randomUUID(),"5571888887777",threadSemCliente);
 await verificar("Nao usar thread associada a outro cliente",randomUUID(),bob,"5571777776666",threadBob);
 await conn.query("UPDATE whatsapp_threads SET ativo=false WHERE id=$1",[threadBob]);
 await verificar("Conversa inativa nao pode receber PDF",quatro[1],bob,"5571999998888",null);
 console.log("WHATSAPP_PDF_CLIENTE_POSTGRES:",aprovados,"cenarios aprovados; nenhum PDF ou mensagem enviado");
}finally{
 if(criado){await conn.query("SET search_path TO public");await conn.query(`DROP SCHEMA "${schema}" CASCADE`);console.log("WHATSAPP_PDF_CLIENTE_LIMPEZA: SUCCESS")}
 conn.release();await pool.end();
}
