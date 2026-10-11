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
 const tag="HOMOLOG-SALDO73-"+randomUUID();const fixtures:{kind:string;id:string;desc:string}[]=[];
 const limpar=async(f:{kind:string;id:string;desc:string})=>{const table=f.kind==="pagar"?"contas_pagar":"contas_receber",ledger=f.kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=f.kind==="pagar"?"conta_pagar_id":"conta_receber_id";await db.query("DELETE FROM "+ledger+" p USING "+table+" c WHERE p."+fk+"=c.id AND c.id=$1 AND c.descricao=$2 AND p.observacao=$3 AND p.registrado_por=$4",[f.id,f.desc,tag,session.userId]);await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[f.id,f.desc]);};
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(kind:string,id:string,valor:number,key:string)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+"/"+id+"/pagamento",{method:"POST",headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify({valor,observacao:tag,solicitacao_id:key}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});return {status:r.status,body:await r.json().catch(()=>({}))};};
  add("Automações desligadas no início",await flags());
  for(const kind of ["pagar","receber"]){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   const criar=async(suffix:string)=>{const desc=tag+"-"+kind+"-"+suffix;const id=(await db.query("INSERT INTO "+table+"(descricao,valor,valor_pago,status) VALUES($1,1,0,'PENDENTE') RETURNING id",[desc])).rows[0].id;const f={kind,id,desc};fixtures.push(f);return f;};
   const resumo=async(id:string)=>(await db.query("SELECT valor_pago,status FROM "+table+" WHERE id=$1",[id])).rows[0];
   const sum=async(id:string)=>(await db.query("SELECT count(*)::int AS n,COALESCE(sum(valor),0) AS pago,count(DISTINCT solicitacao_id)::int AS chaves FROM "+ledger+" WHERE "+fk+"=$1",[id])).rows[0];
   const a=await criar("EXCEDENTE");add(kind+" conta excedente exclusivamente fictícia criada",(await db.query("SELECT id FROM "+table+" WHERE id=$1 AND descricao=$2",[a.id,a.desc])).rowCount===1);
   const keys=[randomUUID(),randomUUID()];const excess=await Promise.all(keys.map(k=>call(kind,a.id,0.70,k)));
   add(kind+" chaves distintas concorrentes aceitam uma e rejeitam excedente",excess.filter(r=>r.status===200&&r.body.ok===true).length===1&&excess.filter(r=>r.status===400&&r.body.ok===false).length===1);
   const winner=excess.findIndex(r=>r.status===200&&r.body.ok===true);if(winner<0)throw Error("Lançamento vencedor ausente.");
   let sums=await sum(a.id),row=await resumo(a.id);add(kind+" razão contém só um lançamento de 0,70",sums.n===1&&Number(sums.pago)===0.70);
   add(kind+" resumo preserva saldo parcial de 0,30",Number(row.valor_pago)===0.70&&row.status==="PARCIAL");
   const repeat=await call(kind,a.id,0.70,keys[winner]);add(kind+" repetição vencedora recupera resposta",repeat.status===200&&repeat.body.repetido===true);
   sums=await sum(a.id);add(kind+" repetição não duplica o lançamento vencedor",sums.n===1&&Number(sums.pago)===0.70);
   const completion=await call(kind,a.id,0.30,randomUUID());add(kind+" saldo restante aceita novo lançamento de 0,30",completion.status===200&&completion.body.ok===true);
   sums=await sum(a.id);row=await resumo(a.id);add(kind+" conta excedente termina quitada com dois lançamentos",sums.n===2&&Number(sums.pago)===1&&Number(row.valor_pago)===1&&row.status==="PAGO");
   const b=await criar("VALIDA");add(kind+" conta concorrente válida exclusivamente fictícia criada",(await db.query("SELECT id FROM "+table+" WHERE id=$1 AND descricao=$2",[b.id,b.desc])).rowCount===1);
   const valid=await Promise.all([call(kind,b.id,0.30,keys[winner]),call(kind,b.id,0.70,randomUUID())]);
   add(kind+" lançamentos concorrentes de 0,30 e 0,70 são aceitos",valid.every(r=>r.status===200&&r.body.ok===true));
   sums=await sum(b.id);add(kind+" razão válido possui duas chaves distintas e total 1,00",sums.n===2&&sums.chaves===2&&Number(sums.pago)===1);
   row=await resumo(b.id);add(kind+" resumo válido termina quitado sem exceder saldo",Number(row.valor_pago)===1&&row.status==="PAGO");
   const isolated=(await db.query("SELECT "+fk+" AS conta,valor FROM "+ledger+" WHERE "+fk+"=ANY($1::uuid[]) AND solicitacao_id=$2",[[a.id,b.id],keys[winner]])).rows;
   add(kind+" mesma chave em contas diferentes mantém valores isolados",isolated.length===2&&isolated.some((r:any)=>r.conta===a.id&&Number(r.valor)===0.70)&&isolated.some((r:any)=>r.conta===b.id&&Number(r.valor)===0.30));
   for(const f of [a,b]){await limpar(f);add(kind+" fixture "+(f===a?"excedente":"válida")+" própria removida",(await db.query("SELECT id FROM "+table+" WHERE id=$1",[f.id])).rowCount===0&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[f.id])).rowCount===0);}
  }
  add("Automações permanecem desligadas",await flags());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Concorrência HTTP real com chaves distintas em quatro contas fictícias próprias e limpeza. Não testa escrita externa que ignore bloqueio, banco externo ou mensagens."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{for(const f of fixtures)await limpar(f).catch(()=>{});}
}
