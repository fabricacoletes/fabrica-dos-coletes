import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const tag="HOMOLOG-LOCK80-"+randomUUID();const own:{table:string;ledger:string;fk:string;id:string;desc:string}[]=[];
 const cleanup=async()=>{for(const f of own)await db.query("DELETE FROM "+f.table+" c WHERE id=$1 AND descricao=$2 AND observacoes=$3 AND COALESCE(valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+f.ledger+" WHERE "+f.fk+"=c.id)",[f.id,f.desc,tag]);};
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  add("Automações desligadas antes da espera",await off());
  for(const kind of ["pagar","receber"] as const){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id",desc=tag+"-"+kind;
   const q=kind==="pagar"?"INSERT INTO contas_pagar(descricao,observacoes,valor,valor_pago,status) VALUES($1,$2,1,0,'PENDENTE') RETURNING id":"INSERT INTO contas_receber(descricao,observacoes,cliente_nome_manual,valor,valor_pago,status,origem) VALUES($1,$2,'TESTE LOCK80',1,0,'PENDENTE','MANUAL') RETURNING id";
   const id=(await db.query(q,[desc,tag])).rows[0].id;own.push({table,ledger,fk,id,desc});
   add(kind+" fixture própria de espera criada",(await db.query("SELECT id FROM "+table+" WHERE id=$1 AND descricao=$2 AND observacoes=$3",[id,desc,tag])).rowCount===1);
   const input={descricao:desc,observacoes:tag,valor:1.20,cliente_nome_manual:"TESTE LOCK80"};
   const call=async(method:"PUT"|"DELETE")=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+"/"+id,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:method==="PUT"?JSON.stringify(input):undefined,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))}};
   const holder=await db.connect();
   try{
    await holder.query("BEGIN");await holder.query("SET LOCAL idle_in_transaction_session_timeout='20s'");
    const locked=await holder.query("SELECT id FROM "+table+" WHERE id=$1 AND descricao=$2 AND observacoes=$3 FOR UPDATE",[id,desc,tag]);
    add(kind+" bloqueio retido somente na conta fictícia própria",locked.rowCount===1);
    const [put,del]=await Promise.all([call("PUT"),call("DELETE")]);
    add(kind+" PUT atinge limite de espera com 503",put.status===503&&put.body.ok===false);
    add(kind+" DELETE atinge limite de espera com 503",del.status===503&&del.body.ok===false);
    add(kind+" PUT orienta aguardar e tentar novamente",put.body.erro==="Conta em atualização. Aguarde e tente novamente.");
    add(kind+" DELETE orienta aguardar e tentar novamente",del.body.erro==="Conta em atualização. Aguarde e tente novamente.");
    const row=(await holder.query("SELECT valor,valor_pago,status,descricao,observacoes FROM "+table+" WHERE id=$1",[id])).rows[0];
    add(kind+" tentativas bloqueadas não alteram conta",Number(row?.valor)===1&&Number(row?.valor_pago)===0&&row?.status==="PENDENTE"&&row?.descricao===desc&&row?.observacoes===tag);
    add(kind+" tentativas bloqueadas não criam lançamentos",(await holder.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);
   }finally{try{await holder.query("ROLLBACK")}finally{holder.release()}}
   const put=await call("PUT");add(kind+" PUT confirma após liberar bloqueio",put.status===200&&put.body.ok===true);
   const row=(await db.query("SELECT valor,valor_pago,status FROM "+table+" WHERE id=$1",[id])).rows[0];add(kind+" recuperação aplica edição sem efeito financeiro",Number(row?.valor)===1.20&&Number(row?.valor_pago)===0&&row?.status==="PENDENTE");
   const del=await call("DELETE");add(kind+" DELETE confirma após liberar bloqueio",del.status===200&&del.body.ok===true);
   add(kind+" conta própria e razão ausentes após limpeza",(await db.query("SELECT id FROM "+table+" WHERE id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);
  }
  add("Automações permanecem desligadas após recuperação",await off());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"26 verificações: retenção real de bloqueio PostgreSQL em duas contas fictícias próprias, PUT/DELETE HTTP atingem lock_timeout e recuperam após rollback da transação de bloqueio. Não registra pagamentos, não reinicia banco/serviço nem altera configuração global. Sem clientes reais ou mensagens."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{await cleanup();}
}
