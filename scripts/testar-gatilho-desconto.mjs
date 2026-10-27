import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import {stripTypeScriptTypes} from "node:module";
const src=stripTypeScriptTypes(fs.readFileSync("lib/whatsapp-published-response.ts","utf8")).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>"const {"+n+"}=mocks["+JSON.stringify(p)+"];").replace(/export /g,"");
async function run(text,eligible=true){
 const queries=[]; let send=0;
 const c={query:async(sql,args)=>{
  queries.push(sql);
  if(sql.includes("pg_try_advisory_lock"))return {rows:[{ok:true}]};
  if(sql.includes("UPDATE whatsapp_threads SET modo_atendimento='AGUARDANDO'"))return {rowCount:eligible?1:0,rows:eligible?[{id:"t"}]:[]};
  if(sql.includes("INSERT INTO whatsapp_etiquetas"))return {rows:[{id:"tag"}],rowCount:1};
  return {rows:[],rowCount:1};
 },release(){}};
 const mocks=new Proxy({}, {get:(_,p)=>p==="@/lib/db"?{db:{connect:async()=>c,query:async()=>{throw Error("Unexpected global query")}}}:p==="@/lib/meta-whatsapp"?{enviarTextoWhatsapp:()=>send++}:{}});
 const context={mocks,console};vm.createContext(context);vm.runInContext(src+";this.execute=executarRespostaPublicada;",context);
 const result=await context.execute({threadId:"t",mensagemId:"m",texto:text,waId:"x"});
 return {queries,result,send};
}
for(const text of ["Com o patrocínio de vcs nao tem desconto nenhum?","Qual DESCONTO?","Vocês dão descontos?"]){
 const r=await run(text);assert.match(r.result.motivo,/humanizado/);assert.equal(r.send,0);
 assert.ok(r.queries.some(q=>q.includes("erro_ia=NULL")));assert.ok(r.queries.some(q=>q.includes("INSERT INTO whatsapp_thread_etiquetas")));assert.ok(r.queries.includes("COMMIT"));
}
const stale=await run("desconto",false);assert.match(stale.result.motivo,/cancelado/);assert.equal(stale.queries.some(q=>q.includes("INSERT INTO whatsapp_thread_etiquetas")),false);
console.log("Encaminhamento, etiqueta, erro e mensagem atual verificados.");
