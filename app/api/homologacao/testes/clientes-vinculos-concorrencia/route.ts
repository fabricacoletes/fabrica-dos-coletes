import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API98:"+randomUUID(), nome="CLIENTE FICTICIO API98 "+tag.slice(-8);
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 let id:string|undefined,processoId:string|undefined;
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const clean=async()=>{
  if(processoId)await db.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND fase='ORCAMENTO' AND NOT EXISTS(SELECT 1 FROM processo_itens WHERE processo_id=$1)",[processoId,tag]);
  if(id)await db.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND nome LIKE 'CLIENTE FICTICIO API98%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[id,tag]);
 };
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");
  const port=Number(process.env.PORT||8080);
  const call=async(method:string,path:string,body?:unknown)=>{
   const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
   return {status:r.status,data:await r.json().catch(()=>({}))};
  };
  const created=await call("POST","/api/clientes",{nome,observacoes:tag,ativo:false});
  id=created.data.id;add("POST real cria cliente fictício inativo",created.status===201&&typeof id==="string");
  if(!id)throw Error("Cliente não criado");
  const link=await db.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,valor_entrada_acordado,ativo) VALUES($1,$2,'TESTE API98',$3,$3,'ORCAMENTO','EM_ABERTO',1200,0,400,true) RETURNING id",[id,session.userId,tag]);
  processoId=link.rows[0].id;
  add("Orçamento fictício realmente vinculado ao cliente",(await db.query("SELECT id FROM processos WHERE id=$1 AND cliente_id=$2",[processoId,id])).rowCount===1);
  const rejected=await call("DELETE","/api/clientes/"+id);
  add("DELETE real rejeita cliente com orçamento vinculado",rejected.status===409);
  const put=await call("PUT","/api/clientes/"+id,{nome:nome+" EDITADO",observacoes:tag,ativo:false});
  add("PUT permite edição do cadastro sem perder vínculo",put.status===200&&(await db.query("SELECT id FROM processos WHERE id=$1 AND cliente_id=$2",[processoId,id])).rowCount===1);
  const patch=await call("PATCH","/api/clientes/"+id,{ativo:false});
  add("PATCH inativa cliente com vínculo sem removê-lo",patch.status===200&&(await db.query("SELECT ativo,recebe_campanhas FROM clientes WHERE id=$1 AND observacoes=$2",[id,tag])).rows[0]?.recebe_campanhas===false);
  const attempts=await Promise.all(Array.from({length:6},()=>call("DELETE","/api/clientes/"+id)));
  add("Seis exclusões concorrentes são rejeitadas",attempts.every(r=>r.status===409));
  add("Cliente e orçamento sobrevivem às exclusões concorrentes",(await db.query("SELECT id FROM clientes WHERE id=$1",[id])).rowCount===1&&(await db.query("SELECT id FROM processos WHERE id=$1 AND cliente_id=$2",[processoId,id])).rowCount===1);
  await db.query("DELETE FROM processos WHERE id=$1 AND origem=$2",[processoId,tag]);processoId=undefined;
  const del=await call("DELETE","/api/clientes/"+id);
  add("DELETE real remove cliente depois de eliminar vínculo",del.status===200);
  add("Cliente fictício removido",(await db.query("SELECT id FROM clientes WHERE id=$1",[id])).rowCount===0);
  await clean();
  add("Automações continuam desligadas",await off());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixtures fictícias exclusivas da homologação. Não testa a corrida exata de criação simultânea de vínculo, que requer barreiras transacionais próprias; não envia mensagens ou pagamentos."},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return Response.json({ok:false,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e).slice(0,280)},{status:500});}
 finally{await clean();}
}
