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
 const tag="HOMOLOG_API99:"+randomUUID(),clientes:string[]=[];
 const testes:{nome:string;passou:boolean}[]=[],resultados:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const own=await cx.query("SELECT id,valor_pago,data_inicio_producao,estoque_baixado_em,fase FROM processos WHERE origem=$1 AND observacoes=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId]);
   const ids=own.rows.map(r=>r.id);
   if(own.rows.some(r=>Number(r.valor_pago)!==0||r.data_inicio_producao!=null||r.estoque_baixado_em!=null||r.fase!=="ORCAMENTO"))throw Error("Fixture alterada inesperadamente; preservada.");
   if((await cx.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount||(await cx.query("SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount)throw Error("Efeitos inesperados; fixtures preservadas.");
   await cx.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids]);
   await cx.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[ids]);
   await cx.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND observacoes=$2",[ids,tag]);
   for(const id of clientes)await cx.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND (nome LIKE 'CLIENTE FICTICIO API99%' OR nome LIKE 'Cliente Ficticio API99%') AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[id,tag]);
   await cx.query("COMMIT");
  }catch(e){await cx.query("ROLLBACK");throw e}finally{cx.release()}
 };
 let erro:string|undefined;
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});
  add("Automações desligadas antes da corrida",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida");
  const call=async(method:string,path:string,body?:unknown)=>{
   const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000)});
   return {status:r.status,data:await r.json().catch(()=>({}))};
  };
  for(let rodada=0;rodada<6;rodada++){
   const c=await call("POST","/api/clientes",{nome:"CLIENTE FICTICIO API99 "+rodada,observacoes:tag,ativo:false});
   if(c.status!==201||typeof c.data.id!=="string")throw Error("Falha ao criar cliente próprio");
   const id=c.data.id;clientes.push(id);
   const body={cliente_id:id,vendedor_id:session.userId,equipe_empresa:"TESTE API99",origem:tag,observacoes:tag,itens:[{descricao:"ITEM FICTICIO API99",quantidade:1,valor_unitario:1,desconto:0}]};
   // Both actual HTTP handlers are launched without awaiting either response.
   const runPost=()=>call("POST","/api/orcamentos",body),runDelete=()=>call("DELETE","/api/clientes/"+id);
   let post,del;
   if(rodada%2===0)[post,del]=await Promise.all([runPost(),runDelete()]);
   else [del,post]=await Promise.all([runDelete(),runPost()]);
   resultados.push({rodada:rodada+1,post,del});
   const p=(await db.query("SELECT id,cliente_id,valor_total,valor_pago FROM processos WHERE origem=$1 AND cliente_id=$2",[tag,id])).rows;
   const exists=(await db.query("SELECT id FROM clientes WHERE id=$1",[id])).rowCount===1;
   const created=post.status===201&&del.status===409;
   const deleted=del.status===200&&post.status===400;
   add("Rodada "+(rodada+1)+": resultados HTTP mutuamente consistentes",created||deleted);
   add("Rodada "+(rodada+1)+": nenhum orçamento órfão ou duplicado",created?p.length===1&&p[0].id===post.data.id&&exists:p.length===0&&!exists);
   const ids=p.map(r=>r.id);
   const items=Number((await db.query("SELECT count(*)::int AS n FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[ids])).rows[0].n);
   const history=Number((await db.query("SELECT count(*)::int AS n FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids])).rows[0].n);
   add("Rodada "+(rodada+1)+": itens e histórico atômicos",created?items===1&&history===1:items===0&&history===0);
   add("Rodada "+(rodada+1)+": sem pagamentos ou alteração financeira",p.every(r=>Number(r.valor_pago)===0&&Number(r.valor_total)===1)&&(await db.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount===0);
  }
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Todos os orçamentos próprios removidos",(await db.query("SELECT id FROM processos WHERE origem=$1 OR observacoes=$1",[tag])).rowCount===0);
 add("Todos os clientes próprios removidos",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);
 add("Automações continuam desligadas",await off());
 return Response.json({ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,resultados,limite:"Seis corridas HTTP reais com alternância da ordem de disparo. O escalonamento PostgreSQL decide o vencedor; não garante cobertura das duas ordens de commit nem usa barreiras determinísticas. Somente fixtures próprias; sem mensagens ou pagamentos."},{status:erro?500:200,headers:{"Cache-Control":"no-store"}});
}
