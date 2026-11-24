import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import {stripTypeScriptTypes,createRequire} from "node:module";
const require=createRequire(import.meta.url);
const root=process.env.OWNERSHIP_SOURCE_ROOT||".";
function load(file,mocks,names){
 let js=stripTypeScriptTypes(fs.readFileSync(root+"/"+file,"utf8")).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>"const {"+n+"}=require("+JSON.stringify(p)+");").replace(/export\s+/g,"");
 const exports={};vm.runInNewContext(js+"\nObject.assign(exports,{"+names.join(",")+"});",{exports,process,require:p=>{if(!(p in mocks))throw Error("Unexpected dependency "+p);return mocks[p]},console,Response,URL});return exports;
}
const A="00000000-0000-4000-8000-000000000001",B="00000000-0000-4000-8000-000000000002",I="00000000-0000-4000-8000-000000000003",T="00000000-0000-4000-8000-000000000011";
let db,pool,mem={responsavel_id:null,responsavel_versao:0,atendimento_encerrado:false};
if(process.env.OWNERSHIP_TEST_DATABASE_URL){
 const url=new URL(process.env.OWNERSHIP_TEST_DATABASE_URL);
 assert.ok(["127.0.0.1","localhost"].includes(url.hostname)&&url.pathname==="/whatsapp_owners_ci","Only isolated local CI database is allowed");
 const {Pool}=require("pg");pool=new Pool({connectionString:url.href,max:6});db=pool;
 await db.query(`CREATE TABLE vendedores(id uuid PRIMARY KEY,nome text,ativo boolean);
  CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,ativo boolean DEFAULT true,ultima_mensagem_em timestamptz,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now(),
    aba_atendimento text DEFAULT 'ORCAMENTOS',cliente_id uuid,processo_id uuid,nome text,wa_id text,nao_lidas integer DEFAULT 0);
  CREATE TABLE clientes(id uuid PRIMARY KEY,nome text,foto_url text,equipe_empresa text);
  CREATE TABLE whatsapp_thread_mensagens(thread_id uuid,texto text,excluido_em timestamptz);
  CREATE TABLE processos(id uuid PRIMARY KEY,ativo boolean DEFAULT true,cliente_id uuid,vendedor_id uuid,atualizado_em timestamptz,numero integer,fase text,equipe_empresa text,status text,status_financeiro text);
  CREATE TABLE whatsapp_etiquetas(id uuid PRIMARY KEY,nome text,cor text,ativo boolean);
  CREATE TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid);`);
 await db.query("INSERT INTO vendedores VALUES($1,'Fixture A',true),($2,'Fixture B',true),($3,'Fixture inactive',false)",[A,B,I]);
 await db.query("INSERT INTO whatsapp_threads(id,nome,wa_id) VALUES($1,'Fixture existing','fixture')",[T]);
}else{
 const query=async(sql,args=[])=>{
  if(sql.includes("SELECT responsavel_id,"))return {rows:args[0]===T?[{...mem}]:[],rowCount:args[0]===T?1:0};
  if(sql.includes("SELECT id FROM vendedores"))return {rows:[A,B].includes(args[0])?[{id:args[0]}]:[],rowCount:[A,B].includes(args[0])?1:0};
  if(sql.includes("UPDATE whatsapp_threads SET responsavel_id")){
   mem={responsavel_id:args[1],responsavel_versao:mem.responsavel_versao+1,atendimento_encerrado:args[2]};
  }else if(sql.includes("RETURNING responsavel_id")){
   if(mem.responsavel_id&&mem.responsavel_id!==args[1])return {rows:[],rowCount:0};
   mem.responsavel_versao+=(!mem.responsavel_id||mem.atendimento_encerrado)?1:0;
   mem.responsavel_id=args[1];mem.atendimento_encerrado=false;
   return {rows:[{responsavel_id:args[1]}],rowCount:1};
  }
  return {rows:[],rowCount:0};
 };
 db={query,connect:async()=>({query,release(){}})};
}
let checks=0;const ok=(v,n)=>{assert.ok(v,n);checks++};
const commercial=load("lib/vendedor-comercial.ts",{},["vendedorComercialSql"]);
const own=load("lib/whatsapp-ownership.ts",{"@/lib/db":{db},"@/lib/vendedor-comercial":commercial},["ensureWhatsappOwnershipSchema","alterarResponsavelConversa","assumirParaEnvio","validarFiltroResponsavel"]);
const state=async()=>pool?(await db.query("SELECT responsavel_id,responsavel_versao,atendimento_encerrado FROM whatsapp_threads WHERE id=$1",[T])).rows[0]:{...mem};
const act=(user,acao,versao,destino)=>own.alterarResponsavelConversa({threadId:T,usuarioId:user,acao,versao,destino});
const conflict=async(fn,status=409)=>{await assert.rejects(fn,e=>e.status===status);checks++};
try{
 await own.ensureWhatsappOwnershipSchema();await own.ensureWhatsappOwnershipSchema();
 ok((await state()).responsavel_id===null,"existing conversations remain unassigned");
 for(const f of ["meus","sem","todos",A])ok(own.validarFiltroResponsavel(f)===f,"valid filter "+f);
 for(const f of ["bad","' OR true --","vendedor:bad"])ok((()=>{try{own.validarFiltroResponsavel(f);return false}catch(e){return e.status===400}})(),"invalid filter");
 await act(A,"assumir",0);ok((await state()).responsavel_id===A,"claim");
 await conflict(()=>act(B,"assumir",0));await conflict(()=>act(B,"assumir",1));
 await conflict(()=>act(A,"transferir",1,I));ok((await state()).responsavel_id===A,"inactive target preserves owner");
 await act(A,"transferir",1,B);ok((await state()).responsavel_id===B,"explicit transfer");
 await conflict(()=>own.assumirParaEnvio(T,A));
 await own.assumirParaEnvio(T,B);ok((await state()).responsavel_versao===2,"own send does not change version");
 await conflict(()=>act(B,"encerrar",2),400);
 await conflict(()=>act(B,"reabrir",2),400);
 ok((await state()).responsavel_versao===2&&!(await state()).atendimento_encerrado,"removed actions preserve conversation");
 await act(B,"liberar",2);ok((await state()).responsavel_id===null,"release");
 await own.assumirParaEnvio(T,A);ok((await state()).responsavel_id===A,"first manual send claims");
 await conflict(()=>act(A,"not-an-action",6),400);
 await conflict(()=>own.alterarResponsavelConversa({threadId:"bad",usuarioId:A,acao:"assumir",versao:0}),400);
 if(pool){
  await db.query("UPDATE whatsapp_threads SET responsavel_id=NULL,responsavel_versao=0 WHERE id=$1",[T]);
  const simultaneous=await Promise.allSettled([act(A,"assumir",0),act(B,"assumir",0)]);
  ok(simultaneous.filter(x=>x.status==="fulfilled").length===1&&simultaneous.filter(x=>x.status==="rejected"&&x.reason.status===409).length===1,"two simultaneous claims have one winner");
  await db.query("UPDATE whatsapp_threads SET responsavel_id=NULL,responsavel_versao=0 WHERE id=$1",[T]);
  const sends=await Promise.allSettled([own.assumirParaEnvio(T,A),own.assumirParaEnvio(T,B)]);
  ok(sends.filter(x=>x.status==="fulfilled").length===1,"two sellers cannot automatically claim the same conversation");
  await db.query("UPDATE whatsapp_threads SET responsavel_id=$2,responsavel_versao=0 WHERE id=$1",[T,A]);
  await db.query("INSERT INTO whatsapp_threads(id,nome,wa_id,responsavel_id) VALUES('00000000-0000-4000-8000-000000000012','Fixture B chat','fixture-b',$1),('00000000-0000-4000-8000-000000000013','Fixture waiting','fixture-wait',NULL)",[B]);
  let session={userId:A};
  const noop=async()=>{};
  const listing=load("app/api/whatsapp/conversas/route.ts",{
   "next/server":{after:()=>{}},"@/lib/whatsapp-unread":{reconciliarConversasRespondidas:noop},"@/lib/whatsapp-external-read-sync":{sincronizarLeiturasExternas:noop,estadoSincronizacaoLeitura:()=>({})},
   "@/lib/vendedor-comercial":commercial,"@/lib/db":{db},"@/lib/auth":{getSession:async()=>session},
   "@/lib/whatsapp-ownership":own,"@/lib/ensure-client-photo-schema":{ensureClientPhotoSchema:noop},
   "@/lib/ensure-whatsapp-inbox-schema":{ensureWhatsappInboxSchema:noop},
   "@/lib/ensure-commercial-names":{ensureCommercialNamesNormalized:noop},
   "@/lib/whatsapp-reconcile":{reconciliarWhatsappOperacao:noop},
   "@/lib/whatsapp-recovery":{mapearConversasParadasPorFluxoAntigo:noop,recuperarConversasParadasPorFluxoAntigo:noop,auditarProcessoWhatsapp3000:noop}
  },["GET"]);
  async function list(query=""){const r=await listing.GET(new Request("http://localhost/api/whatsapp/conversas"+query));return {r,data:await r.json()};}
  let d=await list();ok(d.data.conversas.length===1&&d.data.conversas[0].responsavel_id===A,"default mine uses signed-in user");
  d=await list("?responsavel=sem");ok(d.data.conversas.length===1&&d.data.conversas[0].responsavel_id===null,"unassigned filter");
  d=await list("?responsavel=todos");ok(d.data.conversas.length===3,"everyone remains visible");
  d=await list("?responsavel="+B);ok(d.data.conversas.length===1&&d.data.conversas[0].responsavel_nome==="Fixture B","seller filter and name");
  await db.query("UPDATE whatsapp_threads SET atendimento_encerrado=true WHERE id=$1",[T]);
  d=await list();ok(d.data.conversas.length===1,"legacy closed conversation remains visible");
  d=await list("?encerradas=1");ok(d.data.conversas.length===1,"legacy parameter does not change visibility");
  d=await list("?responsavel=todos&busca=waiting");ok(d.data.conversas.length===1&&d.data.conversas[0].nome==="Fixture waiting","search combines with ownership");
  d=await list("?responsavel=bad");ok(d.r.status===400,"invalid filter rejected");
  session=null;d=await list();ok(d.r.status===401,"unauthenticated denied");
  await db.query("UPDATE whatsapp_threads SET atendimento_encerrado=false WHERE id=$1",[T]);
  ok((await state()).responsavel_id===A,"new contact can reopen without losing owner");
 }
 console.log(JSON.stringify({passed:checks,database:pool?"isolated PostgreSQL":"mock",messagesSent:0,productionWrites:0}));
}finally{if(pool)await pool.end();}
