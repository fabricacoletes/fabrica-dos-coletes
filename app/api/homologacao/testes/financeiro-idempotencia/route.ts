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
 const tag="HOMOLOG-IDEM70-"+randomUUID();const fixtures:{kind:string;id:string}[]=[];
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(kind:string,id:string,valor:unknown,chave:string,observacao=tag)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+"/"+id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify({valor,observacao,solicitacao_id:chave}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});return {status:r.status,body:await r.json().catch(()=>({}))};};
  add("Automações desligadas no início",await flags());
  for(const kind of ["pagar","receber"]){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   const id=(await db.query("INSERT INTO "+table+"(descricao,valor,valor_pago,status) VALUES($1,1,0,'PENDENTE') RETURNING id",[tag])).rows[0].id;fixtures.push({kind,id});
   add(kind+" conta exclusivamente fictícia criada",(await db.query("SELECT id FROM "+table+" WHERE id=$1 AND descricao=$2",[id,tag])).rowCount===1);
   add(kind+" chave inválida rejeitada",(await call(kind,id,0.30,"invalida")).status===400);
   const chave=randomUUID();const results=await Promise.all([call(kind,id,0.30,chave),call(kind,id,0.30,chave)]);
   add(kind+" requisições concorrentes da mesma chave são atendidas",results.every(r=>r.status===200&&r.body.ok===true)&&results.filter(r=>r.body.repetido===true).length===1);
   let sum=(await db.query("SELECT count(*)::int AS n,sum(valor) AS pago FROM "+ledger+" WHERE "+fk+"=$1",[id])).rows[0];
   add(kind+" concorrência registra exatamente um lançamento",sum.n===1&&Number(sum.pago)===0.30);
   const repeat=await call(kind,id,"0.30",chave);add(kind+" repetição sequencial recupera resposta",repeat.status===200&&repeat.body.repetido===true&&Number(repeat.body.valor_pago)===0.30);
   add(kind+" mesma chave com valor divergente é conflito",(await call(kind,id,0.31,chave)).status===409);
   add(kind+" mesma chave com observação divergente é conflito",(await call(kind,id,0.30,chave,tag+" ALTERADA")).status===409);
   sum=(await db.query("SELECT count(*)::int AS n,sum(valor) AS pago FROM "+ledger+" WHERE "+fk+"=$1",[id])).rows[0];
   add(kind+" repetição e conflitos preservam razão e resumo",sum.n===1&&Number(sum.pago)===0.30&&Number((await db.query("SELECT valor_pago FROM "+table+" WHERE id=$1",[id])).rows[0].valor_pago)===0.30);
   const second=await call(kind,id,0.70,randomUUID());add(kind+" nova chave permite novo lançamento",second.status===200&&second.body.ok===true);
   const row=(await db.query("SELECT valor_pago,status FROM "+table+" WHERE id=$1",[id])).rows[0];sum=(await db.query("SELECT count(*)::int AS n,sum(valor) AS pago FROM "+ledger+" WHERE "+fk+"=$1",[id])).rows[0];
   add(kind+" duas chaves quitam exatamente 1,00",sum.n===2&&Number(sum.pago)===1&&Number(row.valor_pago)===1&&row.status==="PAGO");
   await db.query("DELETE FROM "+ledger+" WHERE "+fk+"=$1 AND observacao=$2 AND registrado_por=$3",[id,tag,session.userId]);
   await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[id,tag]);
   add(kind+" fixtures próprias removidas",(await db.query("SELECT id FROM "+table+" WHERE id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);
  }
  add("Automações permanecem desligadas",await flags());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Repetição e concorrência HTTP real com chave em contas fictícias próprias. Não certifica cliques na interface, perda real da resposta ou APIs antigas sem chave. Sem banco externo ou mensagens."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{for(const {kind,id} of fixtures){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";await db.query("DELETE FROM "+ledger+" p USING "+table+" c WHERE p."+fk+"=c.id AND c.id=$1 AND c.descricao=$2 AND p.observacao=$2 AND p.registrado_por=$3",[id,tag,session.userId]).catch(()=>{});await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[id,tag]).catch(()=>{});}}
}
