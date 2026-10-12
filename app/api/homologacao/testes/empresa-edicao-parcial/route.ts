import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {updateCompany} from "@/lib/company-write";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureCompanySchema} from "@/lib/ensure-company-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[],add=(nome:string,passou:boolean)=>testes.push({nome,passou});let erro:string|undefined;
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const hash=async()=>(await db.query("SELECT md5(to_jsonb(e)::text) AS hash FROM public.empresa_configuracao e WHERE id=1")).rows[0]?.hash;
 if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
 const businessHash=async()=>(await db.query("SELECT md5((to_jsonb(e)-'atualizado_por'-'atualizado_em')::text) AS hash FROM public.empresa_configuracao e WHERE id=1")).rows[0]?.hash;
 const businessBefore=await businessHash();await ensureCompanySchema();
 add("Preparação do esquema preserva dados existentes",await businessHash()===businessBefore);
 const original=await hash(),cx=await db.connect();
 try{
  await cx.query("BEGIN");await cx.query("SET LOCAL statement_timeout='10s'");await cx.query("SET LOCAL lock_timeout='3s'");
  await cx.query("CREATE TEMP TABLE empresa_configuracao (LIKE public.empresa_configuracao INCLUDING DEFAULTS) ON COMMIT DROP");
  const namespace=(await cx.query("SELECT n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid='empresa_configuracao'::regclass")).rows[0]?.nspname;
  if(!namespace?.startsWith("pg_temp_"))throw Error("Tabela não é temporária; nenhuma escrita permitida");add("Escrita direcionada exclusivamente à tabela temporária própria",true);
  await cx.query("INSERT INTO empresa_configuracao(id,nome_fantasia,razao_social,cnpj,whatsapp,email,atualizado_em) VALUES(1,'FICTICIO112','RAZAO112','00000000000000','+55 71 90000-0000','ficticio@example.invalid','2000-01-01')");
  add("Atualização parcial real encontra registro",await updateCompany(cx,{nome_fantasia:"EDITADO112"},session.userId));
  let row=(await cx.query("SELECT * FROM empresa_configuracao WHERE id=1")).rows[0];
  add("Campo fornecido atualizado",row.nome_fantasia==="EDITADO112");
  add("Campos omitidos preservados",row.razao_social==="RAZAO112"&&row.cnpj==="00000000000000"&&row.whatsapp==="+55 71 90000-0000"&&row.email==="ficticio@example.invalid");
  add("Auditoria atualizada na mesma gravação",row.atualizado_por===session.userId&&new Date(row.atualizado_em).getUTCFullYear()>2000);
  await updateCompany(cx,{email:null},session.userId);row=(await cx.query("SELECT * FROM empresa_configuracao WHERE id=1")).rows[0];
  add("Limpeza explícita preserva demais campos",row.email===null&&row.nome_fantasia==="EDITADO112"&&row.razao_social==="RAZAO112");
  const before=JSON.stringify(row);let rejected=false;try{await updateCompany(cx,{nome_fantasia:true},session.userId)}catch{rejected=true}
  add("Tipo inválido não altera tabela temporária",rejected&&JSON.stringify((await cx.query("SELECT * FROM empresa_configuracao WHERE id=1")).rows[0])===before);
  await cx.query("DELETE FROM empresa_configuracao WHERE id=1");add("Registro ausente não gera falso sucesso",!await updateCompany(cx,{nome_fantasia:"AUSENTE112"},session.userId));
 }catch(e){erro=String(e).slice(0,280)}
 finally{let discard=false;try{await cx.query("ROLLBACK")}catch(e){erro=(erro||"")+" Rollback: "+String(e);discard=true}cx.release(discard)}
 add("Cadastro compartilhado preservado integralmente",await hash()===original);add("Automações continuam desligadas",await off());
 const resultado={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Função SQL real usada peloPUT executada em tabela temporária própria, resolvida e verificada em pg_temp antes de gravar. Transação revertida. Não executaPUT válido no cadastro compartilhado nem certifica concorrência entre operadores."};
 console.info("HOMOLOG_RESULT112 "+JSON.stringify({executado_em:new Date().toISOString(),resultado}));return Response.json(resultado,{status:erro?500:200});
}
