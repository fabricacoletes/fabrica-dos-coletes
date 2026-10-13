import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {QUOTE_BODY_MAX_BYTES as max} from "@/lib/quote-body";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const tag="TESTE HOMOLOG_API142:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 let id:string|undefined,erro:string|undefined,before:string|undefined;
 const snapshot=async()=>JSON.stringify((await db.query("SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) AS hash FROM produtos p WHERE dados_fiscais->>'fixture' IS DISTINCT FROM $1",[tag])).rows[0]);
 const cleanup=async()=>{
  const cx=await db.connect();let discard=false;
  try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");
   const own=await cx.query("SELECT id,nome,codigo,preco,ativo FROM produtos WHERE dados_fiscais->>'fixture'=$1 FOR UPDATE",[tag]),ids=own.rows.map((p:any)=>p.id);
   if(own.rows.some((p:any)=>!p.nome.startsWith(tag)||!/^[0-9]{4}$/.test(p.codigo)||Number(p.preco)!==0||p.ativo!==false))throw Error("Identidade divergente; preservada.");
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
  const base={nome:tag,codigo:code,preco:0,ativo:false,dados_fiscais:{fixture:tag,padding:""}};
  const encode=(bytes:number,versao?:string)=>{const value={...base,...(versao?{versao}:{})};const overhead=Buffer.byteLength(JSON.stringify(value));if(bytes<overhead)throw Error("Limite de fixture inválido.");return JSON.stringify({...value,dados_fiscais:{fixture:tag,padding:"a".repeat(bytes-overhead)}})};
  const exact=encode(max),large=encode(max+1),utf8=JSON.stringify({...base,dados_fiscais:{fixture:tag,padding:"á".repeat(max/2)}});
  const created=await call("POST","",exact);id=created.data.id;
  add("POST com1MB exato aceita201",created.status===201&&typeof id==="string");
  if(typeof id!=="string")throw Error("Fixture não criada.");
  const ownHash=async()=>JSON.stringify((await db.query("SELECT md5(to_jsonb(p)::text) AS hash FROM produtos p WHERE id=$1",[id])).rows[0]);
  let prior=await ownHash();
  const sameCount=async()=>Number((await db.query("SELECT count(*)::int AS n FROM produtos WHERE dados_fiscais->>'fixture'=$1",[tag])).rows[0]?.n)===1;
  for(const [caso,body]of [["ASCII acima1MB",large],["UTF8 acima1MB",utf8]] as const){
   add("POST413 "+caso,(await call("POST","",body)).status===413);
   add("PUT413 "+caso,(await call("PUT","/"+id,body)).status===413);
   add("Rejeição preserva registro e não duplica "+caso,await ownHash()===prior&&await sameCount());
  }
  const malformed=[["JSON malformado","{"],["UTF8 inválido",new Uint8Array([255])]] as const;
  for(const [caso,body]of malformed){add("Corpo inválido400 "+caso,(await call("PUT","/"+id,body)).status===400);add("Corpo inválido preserva "+caso,await ownHash()===prior)}
  add("PUT com1MB exato aceita200",(await call("PUT","/"+id,encode(max,await versionOf(id)))).status===200);
  const name200=tag+"x".repeat(200-tag.length),valid={...base,nome:name200,dados_fiscais:{fixture:tag}};
  add("Nome com200caracteres aceita200",(await call("PUT","/"+id,JSON.stringify({...valid,versao:await versionOf(id)}))).status===200);
  add("Nome limite persistido",(await db.query("SELECT nome FROM produtos WHERE id=$1",[id])).rows[0]?.nome===name200);
  prior=await ownHash();
  for(const [caso,bad]of [["nome201",{...valid,nome:name200+"x"}],["campo fiscal21",{...valid,ncm:"x".repeat(21)}],["preço acimaNUMERIC",{...valid,preco:10000000000}]] as const){
   add("Campo inválido400 "+caso,(await call("PUT","/"+id,JSON.stringify({...bad,versao:await versionOf(id)}))).status===400);
   add("Campo inválido preserva "+caso,await ownHash()===prior);
  }
 }catch(e){erro=String(e).slice(0,300)}
 finally{
  try{add("Limpeza exclusiva de todos produtos próprios",await cleanup())}catch(e){add("Limpeza exclusiva de todos produtos próprios",false);erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,240)}
  if(before!==undefined)add("Catálogo compartilhado intacto",await snapshot()===before);
 }
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,tag,limite:"POST/PUT HTTP autenticados internos:1MBmedidoemUTF8,limiteexato/413,JSON/UTF8inválidos,texto/fiscal/preço,hashes e limpeza só produtos próprios. Metadados fiscais são fictícios, nenhumXML/transmissão,pagamento/estoque/produção. Não certifica proxy externo, concorrência de edição ou permissões por cargo."};
 console.info("HOMOLOG_RESULT142 "+JSON.stringify({etapa:142,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}

