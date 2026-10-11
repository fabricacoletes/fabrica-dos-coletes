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
 const tag="HOMOLOG-RAZAO72-"+randomUUID();const fixtures:{kind:string;id:string}[]=[];
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(kind:string,id:string,valor:number)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+"/"+id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify({valor,observacao:tag,solicitacao_id:randomUUID()}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});return {status:r.status,body:await r.json().catch(()=>({}))};};
  add("Automações desligadas no início",await flags());
  for(const kind of ["pagar","receber"]){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   const id=(await db.query("INSERT INTO "+table+"(descricao,valor,valor_pago,status) VALUES($1,1,0.20,'PARCIAL') RETURNING id",[tag])).rows[0].id;fixtures.push({kind,id});
   const resumo=async()=>Number((await db.query("SELECT valor_pago FROM "+table+" WHERE id=$1 AND descricao=$2",[id,tag])).rows[0].valor_pago);
   const sum=async()=>(await db.query("SELECT count(*)::int AS n,COALESCE(sum(valor),0) AS pago FROM "+ledger+" WHERE "+fk+"=$1",[id])).rows[0];
   let r=await call(kind,id,0.10);add(kind+" resumo sem razão bloqueia novo lançamento",r.status===400&&String(r.body.erro).includes("divergentes"));
   let sums=await sum();add(kind+" rejeição preserva resumo e razão vazia",await resumo()===0.20&&sums.n===0);
   await db.query("UPDATE "+table+" SET valor_pago=0 WHERE id=$1 AND descricao=$2",[id,tag]);
   const own=(await db.query("INSERT INTO "+ledger+"("+fk+",valor,observacao,registrado_por) VALUES($1,0.20,$2,$3) RETURNING id",[id,tag,session.userId])).rows[0].id;
   r=await call(kind,id,0.10);add(kind+" razão sem resumo bloqueia novo lançamento",r.status===400&&String(r.body.erro).includes("divergentes"));
   sums=await sum();add(kind+" rejeição preserva lançamento existente e resumo zero",await resumo()===0&&sums.n===1&&Number(sums.pago)===0.20);
   await db.query("UPDATE "+table+" SET valor_pago=0.10 WHERE id=$1 AND descricao=$2",[id,tag]);
   r=await call(kind,id,0.10);add(kind+" resumo parcial divergente bloqueia novo lançamento",r.status===400&&String(r.body.erro).includes("divergentes"));
   sums=await sum();add(kind+" divergência não é reparada automaticamente",await resumo()===0.10&&sums.n===1&&Number(sums.pago)===0.20);
   await db.query("UPDATE "+table+" SET valor_pago=0.20 WHERE id=$1 AND descricao=$2",[id,tag]);
   r=await call(kind,id,0.30);add(kind+" razão e resumo consistentes permitem centavos válidos",r.status===200&&r.body.ok===true);
   sums=await sum();add(kind+" lançamento atualiza razão e resumo para 0,50",await resumo()===0.50&&sums.n===2&&Number(sums.pago)===0.50);
   await db.query("DELETE FROM "+ledger+" WHERE "+fk+"=$1 AND id<>$2 AND observacao=$3 AND registrado_por=$4",[id,own,tag,session.userId]);
   for(const [label,v] of [["negativo",-0.20],["acima do total",1.01]] as const){
    await db.query("UPDATE "+ledger+" SET valor=$1 WHERE id=$2 AND "+fk+"=$3 AND observacao=$4 AND registrado_por=$5",[v,own,id,tag,session.userId]);
    await db.query("UPDATE "+table+" SET valor_pago=$1 WHERE id=$2 AND descricao=$3",[v,id,tag]);
    r=await call(kind,id,0.01);add(kind+" razão "+label+" é bloqueada",r.status===400&&String(r.body.erro).includes("divergentes"));
    sums=await sum();add(kind+" bloqueio de razão "+label+" preserva dados fictícios",await resumo()===v&&sums.n===1&&Number(sums.pago)===v);
   }
   await db.query("DELETE FROM "+ledger+" WHERE "+fk+"=$1 AND observacao=$2 AND registrado_por=$3",[id,tag,session.userId]);
   await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[id,tag]);
   add(kind+" fixtures próprias removidas",(await db.query("SELECT id FROM "+table+" WHERE id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);
  }
  add("Automações permanecem desligadas",await flags());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Divergências exclusivamente fictícias e HTTP real, sem reparo automático. Limpeza própria; não confirma recebimento bancário ou envia mensagens."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{for(const {kind,id} of fixtures){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";await db.query("DELETE FROM "+ledger+" p USING "+table+" c WHERE p."+fk+"=c.id AND c.id=$1 AND c.descricao=$2 AND p.observacao=$2 AND p.registrado_por=$3",[id,tag,session.userId]).catch(()=>{});await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[id,tag]).catch(()=>{});}}
}
