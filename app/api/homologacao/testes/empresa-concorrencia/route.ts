import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {updateCompany} from "@/lib/company-write";
import {ensureCompanySchema} from "@/lib/ensure-company-schema";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {randomUUID} from "node:crypto";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const table="homolog_empresa_116_"+randomUUID().replaceAll("-","");
 const tests:{nome:string;passou:boolean}[]=[],add=(nome:string,passou:boolean)=>tests.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
 await ensureCompanySchema();
 const hash=async()=>(await db.query("SELECT md5(to_jsonb(e)::text) AS hash FROM public.empresa_configuracao e WHERE id=1")).rows[0]?.hash;
 const original=await hash();let a:any,b:any,created=false,error:string|undefined;
 const snapshot=async()=>(await a.query(`SELECT e.*,md5(to_jsonb(e)::text) AS versao FROM "${table}" e WHERE id=1`)).rows[0];
 const write=async(client:any,input:unknown,version:string)=>{
  try{await client.query("BEGIN");await client.query("SET LOCAL lock_timeout='3s'");await client.query("SET LOCAL statement_timeout='10s'");
   const result=await updateCompany({query:(sql:string,values:any[])=>client.query(sql.replaceAll("empresa_configuracao",`"${table}"`),values)},input,session.userId,version);
   await client.query("COMMIT");return result;
  }catch(e){await client.query("ROLLBACK");throw e}
 };
 try{
  a=await db.connect();b=await db.connect();
  await a.query("BEGIN");await a.query("SET LOCAL lock_timeout='3s'");await a.query("SET LOCAL statement_timeout='10s'");
  await a.query(`CREATE TABLE "${table}" (LIKE public.empresa_configuracao INCLUDING DEFAULTS)`);created=true;
  await a.query(`INSERT INTO "${table}"(id,nome_fantasia,razao_social,cnpj,email,atualizado_em) VALUES(1,'FICTICIO116','RAZAO116','00000000000000','ficticio@example.invalid','2000-01-01')`);
  await a.query("COMMIT");
  add("Tabela fixture própria criada com identidade exclusiva",(await a.query("SELECT to_regclass($1) AS name",[table])).rows[0]?.name===table);
  add("Duas conexões PostgreSQL independentes",(await a.query("SELECT pg_backend_pid() AS pid")).rows[0].pid!==(await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
  for(let round=0;round<3;round++){
   const before=await snapshot(),names=[`VENCEDOR116_A_${round}`,`VENCEDOR116_B_${round}`];
   const results=await Promise.all([write(a,{nome_fantasia:names[0]},before.versao),write(b,{nome_fantasia:names[1]},before.versao)]);
   const after=await snapshot(),winner=results.findIndex(Boolean);
   add(`Rodada${round}: uma gravação e um conflito`,results.filter(Boolean).length===1);
   add(`Rodada${round}: vencedor preservado e auditoria atômica`,winner>=0&&after.nome_fantasia===names[winner]&&after.razao_social===before.razao_social&&after.email===before.email&&after.atualizado_por===session.userId&&after.versao!==before.versao);
   add(`Rodada${round}: editor antigo não sobrescreve`,!await write(a,{nome_fantasia:"OBSOLETO116"},before.versao)&&JSON.stringify(await snapshot())===JSON.stringify(after));
  }
  let before=await snapshot();add("Recarga permite salvar edição parcial",await write(a,{email:null},before.versao));
  let after=await snapshot();add("Limpeza explícita preserva os outros campos",after.email===null&&after.nome_fantasia===before.nome_fantasia&&after.razao_social===before.razao_social);
  before=after;
  await b.query("BEGIN");await b.query(`SELECT id FROM "${table}" WHERE id=1 FOR UPDATE`);
  let code="";try{await write(a,{nome_fantasia:"BLOQUEADO116"},before.versao)}catch(e){code=String((e as any).code||"")}
  add("Espera por bloqueio termina com55P03",code==="55P03");
  add("Operação bloqueada não altera nenhum campo",JSON.stringify(await snapshot())===JSON.stringify(before));
  await b.query("ROLLBACK");
  add("Gravação recupera após liberar bloqueio",await write(a,{nome_fantasia:"RECUPERADO116"},before.versao));
  before=await snapshot();await a.query(`DELETE FROM "${table}" WHERE id=1`);
  add("Registro ausente não gera falso sucesso",!await write(a,{nome_fantasia:"AUSENTE116"},before.versao));
 }catch(e){error=String(e).slice(0,280)}
 finally{
  for(const client of [b,a]){if(client)try{await client.query("ROLLBACK")}catch{client.release(true);if(client===a)a=undefined;else b=undefined}}
  if(created&&a){try{await a.query("BEGIN");await a.query("SET LOCAL lock_timeout='3s'");await a.query("SET LOCAL statement_timeout='10s'");await a.query(`DROP TABLE "${table}"`);await a.query("COMMIT");add("Tabela fixture própria removida",(await a.query("SELECT to_regclass($1) AS name",[table])).rows[0]?.name===null)}catch(e){error=(error||"")+" Limpeza: "+String(e).slice(0,180);try{await a.query("ROLLBACK")}catch{a.release(true);a=undefined}}}
  a?.release();b?.release();
 }
 add("Cadastro compartilhado preservado integralmente",await hash()===original);add("Automações continuam desligadas",await off());
 const result={ok:!error&&tests.every(t=>t.passou),erro:error,total:tests.length,aprovados:tests.filter(t=>t.passou).length,testes:tests,fixture:table,limite:"Três corridas SQL reais da função usada peloPUT em tabela fixture própria,duas conexões,versão atômica,bloqueio e recuperação. Não altera cadastro compartilhado,não certifica duas abasUI ouPUTs concorrentes HTTP. Sem mensagens,pagamentos ou produção."};
 console.info("HOMOLOG_RESULT116 "+JSON.stringify({executado_em:new Date().toISOString(),resultado:result}));return Response.json(result,{status:error?500:200});
}
