import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {ensureManualAccountIdempotencySchema} from "@/lib/manual-account-idempotency";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const tag="HOMOLOG-CREATE83-"+randomUUID(),keys:string[]=[];let schema=false;
 const cleanup=async()=>{if(!schema)return;for(const kind of ["pagar","receber"]){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
  await db.query("DELETE FROM contas_manuais_solicitacoes s WHERE usuario_id=$1 AND tipo=$2 AND solicitacao_id=ANY($3::uuid[]) AND (NOT EXISTS(SELECT 1 FROM "+table+" WHERE id=s.conta_id) OR EXISTS(SELECT 1 FROM "+table+" WHERE id=s.conta_id AND descricao=$4 AND observacoes=$4 AND COALESCE(valor_pago,0)=0))",[session.userId,kind,keys,tag]);
  await db.query("DELETE FROM "+table+" c WHERE descricao=$1 AND observacoes=$1 AND COALESCE(valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[tag]);
 }};
 try{
  await ensureFinanceSchema();await ensureManualAccountIdempotencySchema();schema=true;const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const shared=randomUUID();keys.push(shared);const ids:{[key:string]:string}={};
  add("Automações desligadas antes do cadastro",await off());
  for(const kind of ["pagar","receber"] as const){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   const base={descricao:tag,observacoes:tag,valor:1,vencimento:"2028-02-29",cliente_nome_manual:"TESTE CREATE83",solicitacao_id:shared};
   const call=async(body:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind,{method:"POST",headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))}};
   const count=async()=>Number((await db.query("SELECT count(*)::int AS n FROM "+table+" WHERE descricao=$1 AND observacoes=$1",[tag])).rows[0].n);
   for(const key of ["invalida",123,{}]){const r=await call({...base,solicitacao_id:key});add(kind+" rejeita chave "+JSON.stringify(key)+" sem cadastrar",r.status===400&&await count()===0);}
   const [a,b]=await Promise.all([call(base),call(base)]);ids[kind]=a.body.id;
   add(kind+" cadastros concorrentes confirmam mesma conta",a.status===201&&b.status===201&&typeof a.body.id==="string"&&a.body.id===b.body.id);
   add(kind+" apenas uma execução é nova",Number(a.body.repetido===true)+Number(b.body.repetido===true)===1&&await count()===1);
   const repeat=await call({...base,valor:"1.00",descricao:" "+tag+" "});add(kind+" repetição normalizada retorna conta original",repeat.status===201&&repeat.body.id===a.body.id&&repeat.body.repetido===true&&await count()===1);
   for(const change of [{valor:1.20},{vencimento:"2028-03-01"},{observacoes:tag+"-outra"}]){const r=await call({...base,...change});add(kind+" chave com dados divergentes rejeita "+Object.keys(change)[0],r.status===409&&await count()===1);}
   const own=(await db.query("SELECT usuario_id,tipo,conta_id,resposta FROM contas_manuais_solicitacoes WHERE usuario_id=$1 AND tipo=$2 AND solicitacao_id=$3",[session.userId,kind,shared])).rows[0];add(kind+" chave registrada para operador e tipo corretos",own?.usuario_id===session.userId&&own.tipo===kind&&own.conta_id===a.body.id&&own.resposta.id===a.body.id);
   const other=randomUUID();keys.push(other);const next=await call({...base,solicitacao_id:other});add(kind+" chave nova permite cadastro independente",next.status===201&&next.body.id!==a.body.id&&await count()===2);
   const row=(await db.query("SELECT valor,valor_pago,status FROM "+table+" WHERE id=$1",[a.body.id])).rows[0];add(kind+" contas permanecem pendentes sem pagamentos",Number(row?.valor)===1&&Number(row?.valor_pago)===0&&row.status==="PENDENTE"&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+" IN(SELECT id FROM "+table+" WHERE descricao=$1 AND observacoes=$1)",[tag])).rowCount===0);
   await db.query("DELETE FROM "+table+" c WHERE id=$1 AND descricao=$2 AND observacoes=$2 AND COALESCE(valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[a.body.id,tag]);
   const afterDelete=await call(base);add(kind+" repetir após exclusão não recria conta",afterDelete.status===201&&afterDelete.body.id===a.body.id&&afterDelete.body.repetido===true&&await count()===1);
  }
  add("Mesma chave em pagar e receber permanece separada",typeof ids.pagar==="string"&&typeof ids.receber==="string"&&ids.pagar!==ids.receber);
  await cleanup();for(const table of ["contas_pagar","contas_receber"])add(table+" fixtures removidas",(await db.query("SELECT id FROM "+table+" WHERE descricao=$1 OR observacoes=$1",[tag])).rowCount===0);
  add("Chaves próprias removidas",(await db.query("SELECT conta_id FROM contas_manuais_solicitacoes WHERE usuario_id=$1 AND solicitacao_id=ANY($2::uuid[])",[session.userId,keys])).rowCount===0);
  add("Automações permanecem desligadas",await off());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Chave opcional no POST real: concorrência, repetição normalizada, conflito, chave nova, isolamento por tipo e resposta preservada após exclusão fictícia. Não simula perda real de rede; formulário ainda precisa gerar/preservar chave. Sem pagamentos ou mensagens. Limpeza própria."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500})}
 finally{await cleanup()}
}
