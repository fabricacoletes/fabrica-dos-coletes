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
 const tag="TESTE HOMOLOG_API143:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 let id:string|undefined,erro:string|undefined,before:string|undefined;
 const snapshot=async()=>JSON.stringify((await db.query("SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) AS hash FROM produtos p WHERE dados_fiscais->>'fixture' IS DISTINCT FROM $1",[tag])).rows[0]);
 const cleanup=async()=>{
  const cx=await db.connect();let discard=false;
  try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");
   const own=await cx.query("SELECT id,nome,codigo,preco,ativo FROM produtos WHERE dados_fiscais->>'fixture'=$1 FOR UPDATE",[tag]),ids=own.rows.map((p:any)=>p.id);
   if(own.rows.some((p:any)=>!p.nome.startsWith(tag)||!/^[0-9]{4}$/.test(p.codigo)||![0,0.01,0.02].includes(Number(p.preco))||p.ativo!==false))throw Error("Identidade divergente; preservada.");
   const links=await cx.query("SELECT (SELECT count(*) FROM processo_itens WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM estoque WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM produto_automacoes WHERE produto_id=ANY($1::uuid[])) AS n",[ids]);
   if(Number(links.rows[0]?.n)!==0)throw Error("Vínculo inesperado; preservado.");
   await cx.query("DELETE FROM produtos WHERE id=ANY($1::uuid[]) AND dados_fiscais->>'fixture'=$2",[ids,tag]);await cx.query("COMMIT");
   return !(await db.query("SELECT id FROM produtos WHERE dados_fiscais->>'fixture'=$1",[tag])).rowCount;
  }catch(e){try{await cx.query("ROLLBACK")}catch{discard=true}throw e}finally{cx.release(discard)}
 };
 try{
  before=await snapshot();add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(method:string,path="",body?:string|Uint8Array)=>{
   const r=await fetch("http://127.0.0.1:"+port+"/api/produtos"+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body as BodyInit|undefined,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)}),data=await r.json().catch(()=>({}));
   const reported=Array.isArray(data.produtos)?{produtos:data.produtos.map((p:any)=>({id:p.id,codigo:p.codigo,nome:p.nome,ativo:p.ativo,versao:p.versao}))}:data;
   evidencias.push({method,path,bytes:body===undefined?0:typeof body==="string"?Buffer.byteLength(body,"utf8"):body.byteLength,status:r.status,data:reported});
   return {status:r.status,data};
  };
  const suggested=await call("GET","?suggest=1"),code=suggested.data.codigo;
  if(suggested.status!==200||!/^[0-9]{4}$/.test(code))throw Error("Código indisponível.");
  const versionOf=async(key:string)=>{const r=await call("GET","?inativos=1"),v=r.data.produtos?.find((p:any)=>p.id===key)?.versao;if(r.status!==200||typeof v!=="string"||!/^[0-9a-f]{32}$/.test(v))throw Error("Versão atual indisponível.");return v};
  const base={nome:tag,codigo:code,preco:0,ativo:false,tamanho:"XG",unidade:"M²",ncm:"FICTICIO",dados_fiscais:{fixture:tag}};
  const created=await call("POST","",JSON.stringify(base));id=created.data.id;
  add("Fixture exclusiva criada201",created.status===201&&typeof id==="string");
  if(typeof id!=="string")throw Error("Fixture não criada.");
  const row=async()=>(await db.query("SELECT to_jsonb(p) AS data,md5(to_jsonb(p)::text) AS hash FROM produtos p WHERE id=$1",[id])).rows[0];
  const prior=await row();
  for(const [caso,version]of [["ausente",undefined],["nula",null],["numérica",1],["booleana",true],["array",[]],["curta","a"],["não hexadecimal","z".repeat(32)]] as const){
   const r=await call("PUT","/"+id,JSON.stringify({codigo:code,nome:tag+" REJEITADO",...(version!==undefined?{versao:version}:{})}));
   add("Versão "+caso+" rejeitada400",r.status===400);add("Versão "+caso+" preserva registro integral",(await row()).hash===prior.hash);
  }
  const v0=await versionOf(id);
  const badCreate=await call("POST","",JSON.stringify({...base,versao:v0}));
  add("POST rejeita versão desconhecida400",badCreate.status===400);
  add("POST rejeitado não duplica fixture",Number((await db.query("SELECT count(*) AS n FROM produtos WHERE dados_fiscais->>'fixture'=$1",[tag])).rows[0]?.n)===1);
  for(let n=1;n<=3;n++){
   const versao=await versionOf(id),proposals=[{codigo:code,nome:tag+" A"+n,preco:0.01,versao},{codigo:code,nome:tag+" B"+n,preco:0.02,versao}];
   const rs=await Promise.all(proposals.map(p=>call("PUT","/"+id,JSON.stringify(p))));
   const wins=rs.map((r,i)=>({r,i})).filter(x=>x.r.status===200),losses=rs.filter(r=>r.status===409&&r.data.codigo==="PRODUTO_EDICAO_CONFLITO");
   add("Disputa "+n+": exatamente um200 e um409",wins.length===1&&losses.length===1);
   const current=await row(),winner=wins.length===1?proposals[wins[0].i]:undefined;
   add("Disputa "+n+": vencedor preservado sem mistura",!!winner&&current.data.nome===winner.nome&&Number(current.data.preco)===winner.preco);
   add("Disputa "+n+": campos omitidos e fiscais preservados",current.data.ativo===false&&current.data.tamanho==="XG"&&current.data.unidade==="M²"&&current.data.ncm==="FICTICIO"&&current.data.dados_fiscais.fixture===tag);
   const stale=await call("PUT","/"+id,JSON.stringify({...proposals[0],nome:tag+" OBSOLETO"}));
   add("Disputa "+n+": versão antiga permanece409",stale.status===409&&stale.data.codigo==="PRODUTO_EDICAO_CONFLITO");
   add("Disputa "+n+": nova tentativa obsoleta não altera hash",(await row()).hash===current.hash);
   add("Disputa "+n+": versão renovada pelo GET",(await versionOf(id))!==versao);
  }
  const recovery=await call("PUT","/"+id,JSON.stringify({codigo:code,nome:tag+" RECUPERADO",preco:0,versao:await versionOf(id)}));
  add("Recuperação com leitura nova200",recovery.status===200);
  add("Recuperação persistida com versão de resposta",(await row()).data.nome===tag+" RECUPERADO"&&recovery.data.versao===await versionOf(id));
  const beforeBad=await row(),bad=await call("PUT","/"+id,JSON.stringify({codigo:code,nome:tag,versao:await versionOf(id),campo_desconhecido:true}));
  add("Campo desconhecido mesmo com versão atual400",bad.status===400);add("Campo desconhecido preserva hash",(await row()).hash===beforeBad.hash);
  add("UUID inexistente com versão válida404",(await call("PUT","/"+randomUUID(),JSON.stringify({codigo:code,nome:tag,versao:await versionOf(id)}))).status===404);

 }catch(e){erro=String(e).slice(0,300)}
 finally{
  try{add("Limpeza exclusiva de todos produtos próprios",await cleanup())}catch(e){add("Limpeza exclusiva de todos produtos próprios",false);erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,240)}
  if(before!==undefined)add("Catálogo compartilhado intacto",await snapshot()===before);
 }
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,tag,limite:"PUT HTTP autenticado: versões ausentes/malformadas, três disputas paralelas na mesma versão,409 e preservação do vencedor/omitidos, recuperação por GET fresco, campos desconhecidos,404, limpeza exclusiva/hash catálogo e automações OFF. Não certifica múltiplos cargos, estoque ou configuração separada de automações."};
 console.info("HOMOLOG_RESULT143 "+JSON.stringify({etapa:143,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
