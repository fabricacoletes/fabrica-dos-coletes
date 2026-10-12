import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {readQuoteSnapshot} from "@/lib/quote-snapshot";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 let erro:string|undefined;
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
  const client=await db.connect();let released=false,discard=false,pid:number|undefined;
  const original=new Error("FALHA FICTICIA LEITURA108");
  const wrapper={query:async(sql:string,...args:any[])=>{
   if(sql==="ROLLBACK")throw Error("FALHA FICTICIA TRANSPORTE108");
   return (client.query as any)(sql,...args);
  },release:(destroy:boolean)=>{released=true;discard=destroy;client.release(destroy)}};
  try{
   await readQuoteSnapshot({connect:async()=>wrapper} as any,async cx=>{
    pid=Number((await cx.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
    throw original;
   });
  }catch(e){add("Erro original preservado após rollback simulado falho",e===original)}
  finally{if(!released){client.release(true);throw Error("Helper não liberou conexão")}}
  add("Conexão PostgreSQL real descartada",released&&discard);
  const reused=await readQuoteSnapshot(db,async cx=>(await cx.query("SELECT pg_backend_pid() AS pid,1 AS valor")).rows[0]);
  add("Leitura real recupera em outra conexão",reused.valor===1&&Number(reused.pid)!==pid);
  const lingering=await db.query("SELECT pid FROM pg_stat_activity WHERE pid=$1 AND state='idle in transaction'",[pid]);
  add("Conexão descartada não permanece em transação",lingering.rowCount===0);
  evidencias.push({pidDescartado:pid,pidRecuperado:reused.pid});
  let originalSeen=false;try{await readQuoteSnapshot(db,async cx=>{await cx.query("SELECT 1");throw original})}catch(e){originalSeen=e===original}
  add("Rollback real preserva erro original",originalSeen);
  add("Pool continua disponível após rollback real",(await db.query("SELECT 1 AS valor")).rows[0].valor===1);
  add("Automações continuam desligadas",await off());
 }catch(e){erro=String(e).slice(0,280)}
 const resultado={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"PostgreSQL real e descarte real de conexão própria; falha de transporte no ROLLBACK injetada por wrapper, não interrupção real da rede. Somente SELECT e transações de leitura; sem fixtures persistentes, mensagens ou pagamentos."};
 console.info("HOMOLOG_RESULT108 "+JSON.stringify({executado_em:new Date().toISOString(),resultado}));
 return Response.json(resultado,{status:erro?500:200});
}
