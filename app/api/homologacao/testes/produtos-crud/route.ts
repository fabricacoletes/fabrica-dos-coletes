import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const tag="TESTE HOMOLOG_API140:"+randomUUID(),names=[tag,tag+" EDITADO",tag+" CORRIDA",tag+" AUTO",tag+" SEM PRECO"];
 const testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[],add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 let erro:string|undefined,before:string|undefined;
 const snapshot=async()=>JSON.stringify((await db.query("SELECT md5(COALESCE(jsonb_agg(jsonb_build_object('id',id,'codigo',codigo,'nome',nome,'preco',preco,'tamanho',tamanho,'unidade',unidade,'ativo',ativo) ORDER BY id)::text,'[]')) AS hash FROM produtos WHERE NOT(nome=ANY($1::text[]))",[names])).rows[0]);
 const cleanup=async()=>{
  const cx=await db.connect();let discard=false;
  try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");
   const own=await cx.query("SELECT id,codigo,nome FROM produtos WHERE nome=ANY($1::text[]) FOR UPDATE",[names]);
   if(own.rows.some((p:any)=>!names.includes(p.nome)||!/^[0-9]{4}$/.test(p.codigo)))throw Error("Identidade da fixture divergente; preservada.");
   const ids=own.rows.map((p:any)=>p.id);
   const linked=await cx.query("SELECT (SELECT count(*) FROM processo_itens WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM estoque WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM produto_automacoes WHERE produto_id=ANY($1::uuid[])) AS total",[ids]);
   if(Number(linked.rows[0]?.total)!==0)throw Error("Vínculo inesperado; fixtures preservadas.");
   await cx.query("DELETE FROM produtos WHERE id=ANY($1::uuid[]) AND nome=ANY($2::text[])",[ids,names]);await cx.query("COMMIT");
   return !(await db.query("SELECT id FROM produtos WHERE nome=ANY($1::text[])",[names])).rowCount;
  }catch(e){try{await cx.query("ROLLBACK")}catch{discard=true}throw e}finally{cx.release(discard)}
 };
 try{
  before=await snapshot();add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(method:string,path="",body?:unknown)=>{
   const r=await fetch("http://127.0.0.1:"+port+"/api/produtos"+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   const data=await r.json().catch(()=>({}));evidencias.push({method,path,status:r.status,data});
   return {status:r.status,data};
  };
  const available=(await db.query("SELECT n::text AS codigo FROM generate_series(1000,9998) n WHERE NOT EXISTS(SELECT 1 FROM produtos p WHERE p.codigo=n::text) ORDER BY n LIMIT 2")).rows.map((r:any)=>r.codigo);
  if(available.length!==2)throw Error("Não há dois códigos livres para fixtures.");
  const [code,other]=available,missing=randomUUID();
  if((await db.query("SELECT id FROM produtos WHERE id=$1",[missing])).rowCount)throw Error("ID ausente inesperado.");
  const listed=await call("GET");add("GET autenticado disponível sem migração operacional",listed.status===200&&Array.isArray(listed.data.produtos));
  const suggestion=await call("GET","?suggest=1");add("Sugestão com quatro dígitos",suggestion.status===200&&/^[0-9]{4}$/.test(suggestion.data.codigo));
  add("Leitura/sugestão preservam catálogo existente",await snapshot()===before);
  const versionOf=async(key:string)=>{
   const r=await call("GET","?inativos=1"),version=r.data.produtos?.find((p:any)=>p.id===key)?.versao;
   if(r.status!==200||typeof version!=="string"||!/^[0-9a-f]{32}$/.test(version))throw Error("Versão atual indisponível.");
   return version;
  };
  const body={codigo:code,nome:tag,preco:"0.30",unidade:"M²",tamanho:"TAM. XG",ativo:false,ncm:"FICTICIO",dados_fiscais:{fixture:tag}};
  const created=await call("POST","",body),id=created.data.id;
  add("POST fictício retorna201",created.status===201&&created.data.ok===true&&typeof id==="string");
  if(typeof id!=="string")throw Error("Produto próprio não criado.");
  const row=async()=>JSON.stringify((await db.query("SELECT * FROM produtos WHERE id=$1",[id])).rows[0]);
  let current=(await db.query("SELECT * FROM produtos WHERE id=$1",[id])).rows[0];
  add("Código/preço/metro quadrado/inatividade persistem",current?.codigo===code&&current?.nome===tag&&Number(current?.preco)===0.30&&current?.unidade==="M²"&&current?.ativo===false);
  const activeOnly=await call("GET");add("GET padrão exclui produto inativo",activeOnly.status===200&&!activeOnly.data.produtos?.some((p:any)=>p.id===id));
  const read=await call("GET","?inativos=1");add("GET lista fixture inativa uma única vez",read.status===200&&read.data.produtos?.filter((p:any)=>p.id===id).length===1);
  const dupe=await call("POST","",body);add("Código duplicado rejeitado409",dupe.status===409);
  add("Duplicidade não cria registro extra",Number((await db.query("SELECT count(*)::int AS n FROM produtos WHERE nome=$1",[tag])).rows[0]?.n)===1);
  const invalid=[null,[],{nome:[]},{preco:true},{preco:[]},{preco:-1},{preco:0.001},{preco:"0.001"},{ativo:"false"},{unidade:"KG"},{campo_oculto:true},{dados_fiscais:[]}];
  for(let i=0;i<invalid.length;i++){
   const bad=invalid[i]===null||Array.isArray(invalid[i])?invalid[i]:{...body,...invalid[i] as object},prior=await row();
   add("POST inválido rejeitado400 caso"+i,(await call("POST","",bad)).status===400);
   const editBad=bad&&typeof bad==="object"&&!Array.isArray(bad)?{...bad,versao:await versionOf(id)}:bad;
   add("PUT inválido rejeitado400 caso"+i,(await call("PUT","/"+id,editBad)).status===400);
   add("Rejeições preservam produto caso"+i,await row()===prior);
  }
  add("PUT UUID inválido400",(await call("PUT","/nao-e-uuid",body)).status===400);
  add("DELETE UUID inválido400",(await call("DELETE","/nao-e-uuid")).status===400);
  add("PUT inexistente404",(await call("PUT","/"+missing,{...body,versao:await versionOf(id)})).status===404);
  add("DELETE inexistente404",(await call("DELETE","/"+missing)).status===404);
  const partial=await call("PUT","/"+id,{codigo:code,nome:tag+" EDITADO",versao:await versionOf(id)});add("PUT parcial retorna200",partial.status===200);
  current=(await db.query("SELECT * FROM produtos WHERE id=$1",[id])).rows[0];
  add("Edição preserva preço/status/unidade/tamanho/fiscal omitidos",current?.nome===tag+" EDITADO"&&Number(current?.preco)===0.30&&current?.ativo===false&&current?.unidade==="M²"&&current?.tamanho==="TAM. XG"&&current?.ncm==="FICTICIO"&&current?.dados_fiscais?.fixture===tag);
  add("Edição válida ativa e altera centavos",(await call("PUT","/"+id,{codigo:code,nome:tag+" EDITADO",preco:0.01,ativo:true,versao:await versionOf(id)})).status===200);
  current=(await db.query("SELECT * FROM produtos WHERE id=$1",[id])).rows[0];add("Ativação/centavo persistem sem habilitar automação",current?.ativo===true&&Number(current?.preco)===0.01&&!(await db.query("SELECT produto_id FROM produto_automacoes WHERE produto_id=$1",[id])).rowCount);
  const raceBody={codigo:other,nome:tag+" CORRIDA",preco:0.01};
  const race=await Promise.all([call("POST","",raceBody),call("POST","",raceBody)]);
  add("Corrida de código resulta201e409",race.filter(r=>r.status===201).length===1&&race.filter(r=>r.status===409).length===1);
  add("Corrida deixa um produto próprio",Number((await db.query("SELECT count(*)::int AS n FROM produtos WHERE nome=$1",[tag+" CORRIDA"])).rows[0]?.n)===1);
  const auto=await call("POST","",{nome:tag+" AUTO",preco:0});add("Código automático cria201 e zero explícito",auto.status===201&&/^[0-9]{4}$/.test(auto.data.codigo));
  const empty=await call("POST","",{nome:tag+" SEM PRECO",preco:""});add("Preço ausente cadastra201 sem coerção",empty.status===201&&(await db.query("SELECT preco FROM produtos WHERE id=$1 AND nome=$2",[empty.data.id,tag+" SEM PRECO"])).rows[0]?.preco===null);
  add("DELETE próprio retorna200",(await call("DELETE","/"+id)).status===200);
  add("Produto excluído não existe",!(await db.query("SELECT id FROM produtos WHERE id=$1",[id])).rowCount);
 }catch(e){erro=String(e).slice(0,300)}
 finally{
  try{add("Limpeza exclusiva remove todos produtos próprios",await cleanup())}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,240)}
  if(before!==undefined)add("Catálogo anterior preservado",await snapshot()===before);
 }
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,tag,limite:"CRUD HTTP autenticado interno com produtos fictícios UUID/marcador próprio. Tipos/centavos/IDs, preservação de campos omitidos, duplicidade/corrida de código, leitura de inativos e limpeza sem vínculos. Não certifica concorrência de edição, exclusão versus vínculo, interface, catálogo real ou automações/estoque."};
 console.info("HOMOLOG_RESULT140 "+JSON.stringify({etapa:140,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}

