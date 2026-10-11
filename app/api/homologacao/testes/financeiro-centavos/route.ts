import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureHomologacaoCadastrosSchema} from "@/lib/ensure-homologacao-cadastros-schema";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {ensurePurchaseXmlSchema} from "@/lib/ensure-purchase-xml-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const flags=async()=>{const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 if(!await flags())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const tag="HOMOLOG-CENT69-"+randomUUID();const fixtures:{kind:string;id:string}[]=[];
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(kind:string,id:string,valor:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+"/"+id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify({valor,observacao:tag}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});return {status:r.status,body:await r.json().catch(()=>({}))};};
  add("Automações desligadas no início",await flags());
  for(const kind of ["pagar","receber"]){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   const id=(await db.query("INSERT INTO "+table+"(descricao,valor,valor_pago,status) VALUES($1,1,0,'PENDENTE') RETURNING id",[tag])).rows[0].id;fixtures.push({kind,id});
   for(const valor of [0.001,0.005,0.009,0.015,-1,0,null,true,{},"NaN","Infinity",1e15]){const r=await call(kind,id,valor);add(kind+" rejeita "+JSON.stringify(valor),r.status===400&&r.body.ok===false);}
   add(kind+" rejeições não gravam razão nem resumo",(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0&&Number((await db.query("SELECT valor_pago FROM "+table+" WHERE id=$1",[id])).rows[0].valor_pago)===0);
   for(const valor of [0.01,0.29,0.70]){const r=await call(kind,id,valor);add(kind+" aceita centavos fictícios "+valor,r.status===200&&r.body.ok===true);}
   const row=(await db.query("SELECT valor_pago,status FROM "+table+" WHERE id=$1",[id])).rows[0];const sum=(await db.query("SELECT count(*)::int AS n,COALESCE(sum(valor),0) AS pago FROM "+ledger+" WHERE "+fk+"=$1 AND observacao=$2",[id,tag])).rows[0];
   add(kind+" razão e resumo quitam exatamente 1,00",Number(row.valor_pago)===1&&row.status==="PAGO"&&sum.n===3&&Number(sum.pago)===1);
   const over=await call(kind,id,0.01);add(kind+" rejeita pagamento além do saldo",over.status===400&&over.body.ok===false);
   await db.query("DELETE FROM "+ledger+" WHERE "+fk+"=$1 AND observacao=$2 AND registrado_por=$3",[id,tag,session.userId]);
   await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[id,tag]);
   add(kind+" fixtures próprias removidas",(await db.query("SELECT id FROM "+table+" WHERE id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);
  }
  add("Automações permanecem desligadas",await flags());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Pagamentos e recebimentos exclusivamente fictícios de contas próprias, com limpeza. Não confirma recebimento bancário, não testa idempotência e não envia mensagens."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{for(const {kind,id} of fixtures){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";await db.query("DELETE FROM "+ledger+" p USING "+table+" c WHERE p."+fk+"=c.id AND c.id=$1 AND c.descricao=$2 AND p.observacao=$2 AND p.registrado_por=$3",[id,tag,session.userId]).catch(()=>{});await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[id,tag]).catch(()=>{});}}
}
