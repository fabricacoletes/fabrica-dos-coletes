import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API101:"+randomUUID(),ids:string[]=[];
 const testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const ps=await cx.query("SELECT id FROM processos WHERE origem=$1 AND observacoes=$1 AND vendedor_id=$2 AND fase='ORCAMENTO' AND valor_pago=0 AND data_inicio_producao IS NULL AND estoque_baixado_em IS NULL FOR UPDATE",[tag,session.userId]);
   const pids=ps.rows.map(p=>p.id);
   if((await cx.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[pids])).rowCount||(await cx.query("SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])",[pids])).rowCount)throw Error("Efeitos inesperados; fixtures preservadas");
   await cx.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[pids]);await cx.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[pids]);await cx.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND observacoes=$2",[pids,tag]);
   for(const id of ids)await cx.query("DELETE FROM clientes c WHERE c.id=$1 AND observacoes=$2 AND nome='Cliente Ficticio API101' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=c.id)",[id,tag]);
   await cx.query("COMMIT");
  }catch(e){await cx.query("ROLLBACK");throw e}finally{cx.release()}
 };
 let erro:string|undefined;
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas antes das barreiras",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");
  const port=Number(process.env.PORT||8080);
  const call=async(method:string,path:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  const create=async()=>{const r=await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API101',$1,false,false) RETURNING id",[tag]);ids.push(r.rows[0].id);return r.rows[0].id as string};
  const payload=(id:string)=>({cliente_id:id,vendedor_id:session.userId,origem:tag,observacoes:tag,equipe_empresa:"TESTE API101",itens:[{descricao:"ITEM FICTICIO API101",quantidade:1,valor_unitario:1}]});
  const waiting=async(pid:number)=>{for(let i=0;i<20;i++){if(Number((await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND $1=ANY(pg_blocking_pids(pid))",[pid])).rows[0].n)>0)return true;await new Promise(r=>setTimeout(r,75))}return false};
  // Order A: uncommitted SQL DELETE blocks the real HTTP budget insertion.
  const a=await create(),deletion=await db.connect();let pending:Promise<any>|undefined;
  try{
   await deletion.query("BEGIN");await deletion.query("SET LOCAL idle_in_transaction_session_timeout='20s'");
   const pid=Number((await deletion.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
   await deletion.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2",[a,tag]);
   pending=call("POST","/api/orcamentos",payload(a));add("POST HTTP observado esperando exclusão não confirmada",await waiting(pid));
   await deletion.query("COMMIT");const r=await pending;pending=undefined;evidencias.push({exclusaoPrimeiro:r});
   add("POST rejeita referência excluída após espera",r.status===400&&r.data.ok===false);
   add("Rejeição de referência não expõe erro SQL",r.data.erro==="Cliente, vendedor ou produto não encontrado. Atualize os dados e tente novamente.");
   add("Exclusão primeiro não deixa cliente ou orçamento",(await db.query("SELECT id FROM clientes WHERE id=$1",[a])).rowCount===0&&(await db.query("SELECT id FROM processos WHERE origem=$1 AND cliente_id=$2",[tag,a])).rowCount===0);
  }finally{try{await deletion.query("ROLLBACK")}finally{deletion.release();if(pending)await pending.catch(()=>undefined)}}
  // Order B: SQL INSERT holds the actual FK key-share lock until commit.
  const b=await create(),insertion=await db.connect();pending=undefined;let linked:string|undefined;
  try{
   await insertion.query("BEGIN");await insertion.query("SET LOCAL idle_in_transaction_session_timeout='20s'");
   const pid=Number((await insertion.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
   linked=(await insertion.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,ativo) VALUES($1,$2,'TESTE API101',$3,$3,'ORCAMENTO','EM_ABERTO',1,0,true) RETURNING id",[b,session.userId,tag])).rows[0].id;
   pending=call("DELETE","/api/clientes/"+b);add("DELETE HTTP observado esperando vínculo não confirmado",await waiting(pid));
   await insertion.query("COMMIT");const r=await pending;pending=undefined;evidencias.push({vinculoPrimeiro:r});
   add("DELETE rejeita vínculo confirmado durante espera",r.status===409&&r.data.ok===false);
   add("Vínculo primeiro preserva cliente e orçamento",(await db.query("SELECT id FROM clientes WHERE id=$1",[b])).rowCount===1&&(await db.query("SELECT id FROM processos WHERE id=$1 AND cliente_id=$2",[linked,b])).rowCount===1);
  }finally{try{await insertion.query("ROLLBACK")}finally{insertion.release();if(pending)await pending.catch(()=>undefined)}}
  // Prolonged update: real POST must time out, roll back, then recover.
  const c=await create(),holder=await db.connect();
  try{
   await holder.query("BEGIN");await holder.query("SET LOCAL idle_in_transaction_session_timeout='20s'");await holder.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 FOR UPDATE",[c,tag]);
   const r=await call("POST","/api/orcamentos",payload(c));evidencias.push({bloqueioProlongado:r});
   add("POST retorna 503 em bloqueio prolongado",r.status===503&&r.data.erro==="Cadastro em atualização. Aguarde e tente novamente.");
   add("POST bloqueado não grava orçamento",(await db.query("SELECT id FROM processos WHERE origem=$1 AND cliente_id=$2",[tag,c])).rowCount===0);
  }finally{try{await holder.query("ROLLBACK")}finally{holder.release()}}
  const recovered=await call("POST","/api/orcamentos",payload(c));add("POST recupera após liberação sem duplicação",recovered.status===201&&(await db.query("SELECT id FROM processos WHERE origem=$1 AND cliente_id=$2",[tag,c])).rowCount===1);
  add("DELETE real rejeita também vínculo criado por POST real",(await call("DELETE","/api/clientes/"+c)).status===409);
  add("Nenhum pagamento ou início de produção",(await db.query("SELECT id FROM pagamentos WHERE processo_id IN(SELECT id FROM processos WHERE origem=$1)",[tag])).rowCount===0&&(await db.query("SELECT id FROM processos WHERE origem=$1 AND (valor_pago<>0 OR data_inicio_producao IS NOT NULL OR estoque_baixado_em IS NOT NULL)",[tag])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Orçamentos próprios removidos",(await db.query("SELECT id FROM processos WHERE origem=$1 OR observacoes=$1",[tag])).rowCount===0);add("Clientes próprios removidos",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações continuam desligadas",await off());
 return Response.json({ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"Duas ordens determinísticas de commit, com espera observada no PostgreSQL: exclusão SQL versus POST HTTP, e inserção SQL versus DELETE HTTP. Complementa as seis corridas HTTP/HTTP da etapa99; não usa dois handlers HTTP simultâneos nas barreiras. Bloqueio prolongado e recuperação do POST real. Somente fixtures próprias; sem mensagens ou pagamentos."},{status:erro?500:200,headers:{"Cache-Control":"no-store"}});
}
