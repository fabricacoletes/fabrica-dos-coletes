import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {SignJWT} from "jose";
import {randomUUID} from "crypto";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_CAL50:"+session.userId,client=await db.connect();let locked=false,id:string|undefined;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const titulo="EVENTO FICTICIO HOMOLOG50:"+session.userId,editado=titulo+" EDITADO";
 try{
  await client.query("SELECT pg_advisory_lock(hashtext($1))",[tag]);locked=true;
  const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");add("Chave Geral, IA e follow-ups desligados",off);
  const old=(await client.query("SELECT id FROM eventos_calendario WHERE origem='MANUAL' AND titulo=ANY($1::text[]) AND cliente_id IS NULL AND processo_id IS NULL",[[titulo,editado]])).rows;if(old.length)throw Error("Fixture anterior preservada; investigar antes de repetir");
  id=(await client.query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,origem,concluido,ativo) VALUES($1,'MANUAL','2026-10-15T12:00:00Z',$2,false,true) RETURNING id",[titulo,"MANUAL"])).rows[0].id;
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta local inválida");
  const base=`http://127.0.0.1:${port}`;
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");
  const call=async(method:string,eventId:string,cookie?:string)=>{
   const headers:Record<string,string>={"Content-Type":"application/json"};if(cookie)headers.Cookie="fdc_session="+cookie;
   const r=await fetch(base+"/api/calendario/"+eventId,{method,headers,body:method==="PUT"?JSON.stringify({titulo:editado,tipo:"MANUAL",data_inicio:"2026-10-16T12:00:00Z",descricao:"DADO FICTICIO HOMOLOG50",concluido:true}):undefined,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   return {status:r.status,body:await r.json().catch(()=>({}))};
  };
  const absent=randomUUID();if(Number((await client.query("SELECT count(*) n FROM vendedores WHERE id=$1",[absent])).rows[0].n)!==0)throw Error("Identificador de usuário fictício inesperado");
  const rejected=await new SignJWT({userId:absent,usuario:"HOMOLOG_NAO_EXISTE",nome:"Usuario ficticio inexistente"}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("1m").sign(new TextEncoder().encode(process.env.AUTH_SECRET!));
  // The short-lived token identifies no account. It is used only on loopback,
  // never returned, logged or persisted, to test the handler beyond JWT middleware.
  add("PUT sem sessão é rejeitado",(await call("PUT",id!)).status===401);
  add("DELETE sem sessão é rejeitado",(await call("DELETE",id!)).status===401);
  add("PUT com token inválido é rejeitado",(await call("PUT",id!,"homolog-invalido")).status===401);
  add("DELETE com token inválido é rejeitado",(await call("DELETE",id!,"homolog-invalido")).status===401);
  add("PUT com JWT de usuário inexistente é rejeitado pelo handler",(await call("PUT",id!,rejected)).status===401);
  add("DELETE com JWT de usuário inexistente é rejeitado pelo handler",(await call("DELETE",id!,rejected)).status===401);
  let row=(await client.query("SELECT * FROM eventos_calendario WHERE id=$1",[id])).rows[0];
  add("Tentativas não autorizadas preservam evento fictício",row.titulo===titulo&&row.ativo===true&&row.concluido===false&&new Date(row.data_inicio).toISOString()==="2026-10-15T12:00:00.000Z");
  const updated=await call("PUT",id!,auth);row=(await client.query("SELECT * FROM eventos_calendario WHERE id=$1",[id])).rows[0];
  add("Operador autenticado edita somente fixture",updated.status===200&&updated.body.ok===true&&row.titulo===editado&&row.concluido===true&&row.origem==="MANUAL"&&row.cliente_id===null&&row.processo_id===null&&new Date(row.data_inicio).toISOString()==="2026-10-16T12:00:00.000Z");
  const removed=await call("DELETE",id!,auth);row=(await client.query("SELECT * FROM eventos_calendario WHERE id=$1",[id])).rows[0];
  add("DELETE autenticado desativa sem exclusão física",removed.status===200&&removed.body.ok===true&&row.ativo===false&&row.origem==="MANUAL");
  add("Evento inativo não pode ser editado",(await call("PUT",id!,auth)).status===404);
  add("Identificador inválido é rejeitado sem consultar evento",(await call("DELETE","nao-e-uuid",auth)).status===400);
  await client.query("DELETE FROM eventos_calendario WHERE id=$1 AND origem=$2 AND titulo=ANY($3::text[]) AND cliente_id IS NULL AND processo_id IS NULL",[id,"MANUAL",[titulo,editado]]);
  add("Fixture fictícia removida após testes HTTP",Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE id=$1",[id])).rows[0].n)===0);
  return Response.json({ok:testes.every(t=>t.passou),total:13,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Requisições HTTP reais apenas no loopback da homologação, sobre um evento fictício sem cliente/pedido. Valida middleware e handler com usuário inexistente. Não expõe tokens, não envia WhatsApp/Meta e remove apenas a fixture própria."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,250),testes},{status:500});}
 finally{
  if(id)await client.query("DELETE FROM eventos_calendario WHERE id=$1 AND origem=$2 AND titulo=ANY($3::text[]) AND cliente_id IS NULL AND processo_id IS NULL",[id,"MANUAL",[titulo,editado]]).catch(()=>{});
  if(locked)await client.query("SELECT pg_advisory_unlock(hashtext($1))",[tag]).catch(()=>{});client.release();
 }
}
