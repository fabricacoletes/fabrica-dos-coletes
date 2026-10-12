import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {ensureCompanySchema} from "@/lib/ensure-company-schema";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {validCompanyFixtureTable} from "@/lib/homolog-company-ui";
import {clienteIdValido} from "@/lib/client-validation";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 if(!clienteIdValido(session.userId))return Response.json({ok:false,erro:"Operador inválido."},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","http","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida."},{status:400});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 await ensureCompanySchema();
 const hash=async()=>(await db.query("SELECT md5(to_jsonb(e)::text) AS hash FROM public.empresa_configuracao e WHERE id=1")).rows[0]?.hash;
 const tests:{nome:string;passou:boolean}[]=[],evidencias:any[]=[],add=(nome:string,passou:boolean)=>tests.push({nome,passou});
 const cx=await db.connect(),tag="HOMOLOG_UI118:"+session.userId;let table="",error:string|undefined;
 const begin=async()=>{await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");await cx.query("SET LOCAL statement_timeout='10s'")};
 const snapshot=async()=>(await cx.query(`SELECT e.*,md5(to_jsonb(e)::text) AS versao FROM public."${table}" e WHERE id=1`)).rows[0];
 const insert=async()=>cx.query(`INSERT INTO public."${table}"(id,nome_fantasia,razao_social,cnpj,email,atualizado_em) VALUES(1,'FICTICIO UI118','RAZAO UI118','00000000000000','ficticio@example.invalid','2000-01-01')`);
 try{
  await begin();await cx.query("SELECT pg_advisory_xact_lock(hashtext('homolog_empresa_ui118_schema'))");
  if(!(await cx.query("SELECT to_regclass('public.homolog_empresa_ui118') AS name")).rows[0]?.name)await cx.query("CREATE TABLE public.homolog_empresa_ui118(usuario_id uuid PRIMARY KEY,tabela text NOT NULL,original_hash text NOT NULL,gravacoes integer NOT NULL DEFAULT 0)");
  await cx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  let map=(await cx.query("SELECT * FROM public.homolog_empresa_ui118 WHERE usuario_id=$1 FOR UPDATE",[session.userId])).rows[0];
  if(!map&&acao==="preparar"){
   table="homolog_empresa_118_"+randomUUID().replaceAll("-","");
   await cx.query(`CREATE TABLE public."${table}" (LIKE public.empresa_configuracao INCLUDING DEFAULTS)`);
   await cx.query(`COMMENT ON TABLE public."${table}" IS '${tag}'`);
   await insert();await cx.query("INSERT INTO public.homolog_empresa_ui118(usuario_id,tabela,original_hash) VALUES($1,$2,$3)",[session.userId,table,await hash()]);
   map=(await cx.query("SELECT * FROM public.homolog_empresa_ui118 WHERE usuario_id=$1",[session.userId])).rows[0];
  }
  if(!map)throw Error("Prepare primeiro o cadastro fictício UI118.");table=map.tabela;
  if(!validCompanyFixtureTable(table))throw Error("Identidade da fixture inválida; nenhuma escrita permitida.");
  if((await cx.query("SELECT obj_description(to_regclass($1),'pg_class') AS marker",["public."+table])).rows[0]?.marker!==tag)throw Error("Tabela fixture ausente ou pertence a outra identidade.");
  await cx.query("COMMIT");
  if(acao==="preparar")return Response.json({ok:true,preparado:true,limite:"Execute primeiro os testes HTTP. Depois abra /configuracoes/empresa?fixture=UI118 em duas abas antes de salvar. A: Nome fantasia HOMOLOG_UI118_VENCEDOR, salvar. B: HOMOLOG_UI118_OBSOLETO, salvar deve rejeitar. Recarregue B, confirme VENCEDOR, altere para HOMOLOG_UI118_RECUPERADO e salve. Verifique/limpe no painel. Não abra o editor normal para este teste."});
  add("Automações desligadas no início",true);
  add("Identidade da tabela fixture própria validada",true);
  if(acao==="http"){
   const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
   const call=async(method:string,body?:unknown,authenticated=true)=>{
    const r=await fetch("http://127.0.0.1:"+Number(process.env.PORT||8080)+"/api/configuracoes/empresa?homologacao=UI118",{method,headers:{"Content-Type":"application/json",...(authenticated?{Cookie:"fdc_session="+auth}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
    const data=await r.json().catch(()=>({}));const result={status:r.status,data};evidencias.push({method,body,authenticated,...result});return result;
   };
   const base=await snapshot();
   add("GET HTTP sem sessão rejeitado",(await call("GET",undefined,false)).status===401);
   add("PUT HTTP sem sessão rejeitado",(await call("PUT",{nome_fantasia:"NAO AUTORIZADO",versao:base.versao},false)).status===401);
   add("Rejeições de sessão preservam todos os campos",JSON.stringify(await snapshot())===JSON.stringify(base));
   for(const versao of [undefined,null,true,"bad"]){const before=await snapshot();const r=await call("PUT",{nome_fantasia:"INVALIDO118",versao});add("PUT rejeita versão inválida "+String(versao),r.status===400&&r.data.ok===false);add("Versão inválida não grava "+String(versao),JSON.stringify(await snapshot())===JSON.stringify(before))}
   for(let round=0;round<3;round++){
    const get=await call("GET"),before=await snapshot();add(`Rodada${round}:GET HTTP expõe fixture e versão`,get.status===200&&get.data.ficticio===true&&get.data.versao===before.versao);
    const names=["HOMOLOG_HTTP118_A_"+round,"HOMOLOG_HTTP118_B_"+round];
    const responses=await Promise.all(names.map(nome_fantasia=>call("PUT",{nome_fantasia,versao:before.versao})));
    const winner=responses.findIndex(r=>r.status===200&&r.data.ok===true),after=await snapshot();
    add(`Rodada${round}:um PUT200 e um409`,responses.filter(r=>r.status===200&&r.data.ok===true).length===1&&responses.filter(r=>r.status===409&&r.data.ok===false).length===1);
    add(`Rodada${round}:vencedor e campos omitidos preservados`,winner>=0&&after.nome_fantasia===names[winner]&&after.razao_social===before.razao_social&&after.email===before.email&&after.atualizado_por===session.userId&&after.versao!==before.versao);
    add(`Rodada${round}:editor antigo409`,(await call("PUT",{nome_fantasia:"OBSOLETO118",versao:before.versao})).status===409);
    add(`Rodada${round}:rejeição obsoleta não grava`,JSON.stringify(await snapshot())===JSON.stringify(after));
   }
   let before=await snapshot();await begin();await cx.query(`SELECT id FROM public."${table}" WHERE id=1 FOR UPDATE`);
   const blocked=await call("PUT",{nome_fantasia:"BLOQUEADO118",versao:before.versao});
   add("PUT HTTP bloqueado retorna503 recuperável",blocked.status===503&&blocked.data.ok===false&&typeof blocked.data.erro==="string"&&!/55P03|UPDATE |SELECT |password|secret/i.test(blocked.data.erro));
   add("PUT bloqueado preserva todos os campos",JSON.stringify(await snapshot())===JSON.stringify(before));await cx.query("ROLLBACK");
   add("PUT HTTP recupera após liberar bloqueio",(await call("PUT",{nome_fantasia:"RECUPERADO HTTP118",versao:before.versao})).status===200);
   before=await snapshot();await cx.query(`DELETE FROM public."${table}" WHERE id=1`);
   add("PUT HTTP de registro removido retorna404",(await call("PUT",{nome_fantasia:"AUSENTE118",versao:before.versao})).status===404);
   add("PUT não recria registro excluído",(await cx.query(`SELECT count(*)::int AS total FROM public."${table}"`)).rows[0].total===0);
   await insert();
   const final=await call("GET");add("Fixture restaurada para teste das abas",final.status===200&&final.data.nome_fantasia==="FICTICIO UI118"&&final.data.ficticio===true);
   if(tests.every(t=>t.passou))await cx.query("UPDATE public.homolog_empresa_ui118 SET gravacoes=0 WHERE usuario_id=$1 AND tabela=$2",[session.userId,table]);
  }else{
   await begin();await cx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
   const row=await snapshot(),writes=(await cx.query("SELECT gravacoes FROM public.homolog_empresa_ui118 WHERE usuario_id=$1 AND tabela=$2 FOR UPDATE",[session.userId,table])).rows[0]?.gravacoes;
   add("Observação visual restaurada e salva pela interface",row.nome_fantasia==="HOMOLOG_UI118_RECUPERADO");
   add("Somente duas gravações válidas da interface",writes===2);
   add("Campos não editados preservados",row.razao_social==="RAZAO UI118"&&row.cnpj==="00000000000000"&&row.email==="ficticio@example.invalid");
   add("Auditoria da fixture identifica o operador",row.atualizado_por===session.userId);
   add("Cadastro compartilhado permanece intacto",await hash()===map.original_hash);
   if(tests.some(t=>!t.passou)){await cx.query("ROLLBACK");return Response.json({ok:false,total:tests.length,aprovados:tests.filter(t=>t.passou).length,testes:tests,erro:"Fixture preservada após falha; corrija antes de limpar."},{status:409})}
   await cx.query(`DROP TABLE public."${table}"`);await cx.query("DELETE FROM public.homolog_empresa_ui118 WHERE usuario_id=$1 AND tabela=$2",[session.userId,table]);await cx.query("COMMIT");
   add("Fixture e vínculo de controle próprios removidos",(await cx.query("SELECT to_regclass($1) AS name",["public."+table])).rows[0]?.name===null&&(await cx.query("SELECT usuario_id FROM public.homolog_empresa_ui118 WHERE usuario_id=$1",[session.userId])).rowCount===0);
  }
  add("Cadastro compartilhado preservado integralmente",await hash()===map.original_hash);add("Automações continuam desligadas",await off());
 }catch(e){error=String(e).slice(0,280)}
 finally{let discard=false;try{await cx.query("ROLLBACK")}catch{discard=true}cx.release(discard)}
 const result={ok:!error&&tests.every(t=>t.passou),erro:error,total:tests.length,aprovados:tests.filter(t=>t.passou).length,testes:tests,evidencias,fixture:table,limite:acao==="http"?"HandlersGET/PUT HTTP reais, somente queryparam UI118 com tabela própria e marcador de dono. Três corridas, bloqueio, recuperação e ausente; fixture restaurada e mantida para duas abas. Cadastro compartilhado/produção intactos.":"Verificação das duas gravações válidas, campos e auditoria em fixture própria. Evidência visual da rejeição/reabertura deve ser registrada; limpeza exclusiva. Sem mensagens ou pagamentos."};
 console.info("HOMOLOG_RESULT118_"+acao+" "+JSON.stringify({executado_em:new Date().toISOString(),resultado:result}));return Response.json(result,{status:error?500:200});
}
