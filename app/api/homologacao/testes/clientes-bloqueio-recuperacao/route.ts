import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API100:"+randomUUID(),ids:string[]=[];
 const testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{for(const id of ids)await db.query("DELETE FROM clientes c WHERE c.id=$1 AND observacoes=$2 AND nome LIKE 'CLIENTE FICTICIO API100%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=c.id)",[id,tag])};
 let erro:string|undefined;
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});
  add("Automações desligadas antes dos bloqueios",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");
  const port=Number(process.env.PORT||8080);
  const call=async(method:string,id:string,body?:unknown)=>{
   const r=await fetch("http://127.0.0.1:"+port+"/api/clientes/"+id,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   return {status:r.status,data:await r.json().catch(()=>({}))};
  };
  const create=async()=>{const r=await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('CLIENTE FICTICIO API100',$1,false,false) RETURNING id",[tag]);ids.push(r.rows[0].id);return r.rows[0].id as string};
  const id=await create();
  const snapshot=async()=>(await db.query("SELECT nome,observacoes,ativo,recebe_campanhas,vendedor_padrao_id FROM clientes WHERE id=$1",[id])).rows[0];
  const initial=await snapshot();
  const holder=await db.connect();
  try{
   await holder.query("BEGIN");await holder.query("SET LOCAL idle_in_transaction_session_timeout='20s'");
   add("Bloqueio retido somente na fixture própria",(await holder.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 FOR UPDATE",[id,tag])).rowCount===1);
   const responses=await Promise.all([call("PUT",id,{nome:"CLIENTE FICTICIO API100 EDITADO",observacoes:tag,ativo:true}),call("PATCH",id,{ativo:true,vendedor_padrao_id:null}),call("DELETE",id)]);
   evidencias.push({bloqueios:responses});
   for(let i=0;i<responses.length;i++){
    const method=["PUT","PATCH","DELETE"][i],r=responses[i];
    add(method+" retorna HTTP 503 após espera limitada",r.status===503&&r.data.ok===false);
    add(method+" informa recuperação sem revelar SQL",r.data.erro==="Cadastro em atualização. Aguarde e tente novamente.");
   }
   add("Operações bloqueadas preservam todos os campos",JSON.stringify(await snapshot())===JSON.stringify(initial));
  }finally{try{await holder.query("ROLLBACK")}finally{holder.release()}}
  const put=await call("PUT",id,{nome:"CLIENTE FICTICIO API100 EDITADO",observacoes:tag,ativo:false});
  add("PUT recupera após liberação do bloqueio",put.status===200&&(await snapshot()).nome==="CLIENTE FICTICIO API100 EDITADO");
  const patch=await call("PATCH",id,{ativo:true,vendedor_padrao_id:null});
  const edited=await snapshot();add("PATCH combinado recupera e grava campos atomicamente",patch.status===200&&edited.ativo===true&&edited.recebe_campanhas===true&&edited.vendedor_padrao_id===null);
  add("DELETE recupera após liberação do bloqueio",(await call("DELETE",id)).status===200);
  add("Cadastro excluído não retorna falso sucesso no PATCH",(await call("PATCH",id,{ativo:false})).status===404);
  // An uncommitted deletion preserves visibility for PATCH's initial SELECT.
  // Observe PostgreSQL's lock wait before committing, instead of assuming timing.
  const gone=await create(),deleter=await db.connect();let pending:Promise<{status:number;data:any}>|undefined;
  try{
   await deleter.query("BEGIN");await deleter.query("SET LOCAL idle_in_transaction_session_timeout='20s'");
   const pid=Number((await deleter.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
   await deleter.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2",[gone,tag]);
   pending=call("PATCH",gone,{ativo:true,vendedor_padrao_id:null});
   let waiting=false;
   for(let i=0;i<20;i++){
    waiting=Number((await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND $1=ANY(pg_blocking_pids(pid))",[pid])).rows[0].n)>0;
    if(waiting)break;
    await new Promise(resolve=>setTimeout(resolve,75));
   }
   add("PATCH HTTP observado aguardando a exclusão não confirmada",waiting);
   await deleter.query("COMMIT");
   const r=await pending;pending=undefined;evidencias.push({exclusaoConcorrente:r});
   add("PATCH rejeita cliente excluído durante sua gravação",r.status===404&&r.data.ok===false&&r.data.erro==="Cliente não encontrado.");
   add("PATCH concorrente não recria cadastro removido",(await db.query("SELECT id FROM clientes WHERE id=$1",[gone])).rowCount===0);
  }finally{try{await deleter.query("ROLLBACK")}finally{deleter.release();if(pending)await pending.catch(()=>undefined)}}
  add("Fixtures não criam orçamento ou venda",(await db.query("SELECT id FROM processos WHERE cliente_id=ANY($1::uuid[])",[ids])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Clientes próprios removidos ao final",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);
 add("Automações continuam desligadas",await off());
 return Response.json({ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"Bloqueios PostgreSQL reais em clientes fictícios próprios. PUT/PATCH/DELETE HTTP com espera limitada e recuperação. Corrida PATCH versus exclusão SQL não confirmada, com espera observada no PostgreSQL. Não certifica todas as edições simultâneas ou exclusões de vendedores; sem mensagens ou pagamentos."},{status:erro?500:200,headers:{"Cache-Control":"no-store"}});
}
