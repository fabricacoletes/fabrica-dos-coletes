import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const flags=async()=>{const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 if(!await flags())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const tag="HOMOLOG-CONT76-"+randomUUID();const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const cleanup=async()=>{for(const kind of ["pagar","receber"]){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";await db.query("DELETE FROM "+table+" c WHERE c.descricao=$1 AND c.observacoes=$1 AND COALESCE(c.valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[tag]);}};
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(kind:string,method:string,id?:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+(id?"/"+id:""),{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});return {status:r.status,body:await r.json().catch(()=>({}))};};
  const input=(valor:unknown)=>({descricao:tag,valor,observacoes:tag,cliente_nome_manual:"TESTE CONTAS UI76",vencimento:null});
  const invalidos=[0.001,0.005,0.009,0.015,-1,0,null,true,{},"NaN","Infinity",1e10];
  add("Automações desligadas no início",await flags());
  for(const kind of ["pagar","receber"]){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   for(const valor of invalidos){const r=await call(kind,"POST",undefined,input(valor));const rows=await db.query("SELECT id FROM "+table+" WHERE descricao=$1 AND observacoes=$1",[tag]);add(kind+" cadastro rejeita "+JSON.stringify(valor)+" sem criar conta",r.status===400&&r.body.ok===false&&rows.rowCount===0);}
   // Limpa somente eventual criação indevida deste grupo, preservando razão externo.
   await cleanup();
   const ids:string[]=[];
   for(const valor of [0.01,"0.29",1.00]){
    const r=await call(kind,"POST",undefined,input(valor));const id=r.body.id;if(typeof id!=="string"||!/^[0-9a-f-]{36}$/i.test(id))throw Error("Cadastro válido não retornou ID.");ids.push(id);
    const row=(await db.query("SELECT valor,valor_pago,status FROM "+table+" WHERE id=$1 AND descricao=$2 AND observacoes=$2",[id,tag])).rows[0];
    add(kind+" cadastra centavos "+valor+" sem pagamento",r.status===201&&r.body.ok===true&&Number(row?.valor)===Number(valor)&&Number(row?.valor_pago)===0&&row?.status==="PENDENTE"&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);
   }
   for(const valor of invalidos){const r=await call(kind,"PUT",ids[0],input(valor));const row=(await db.query("SELECT valor,valor_pago,status,descricao,observacoes FROM "+table+" WHERE id=$1",[ids[0]])).rows[0];add(kind+" edição rejeita "+JSON.stringify(valor)+" e preserva conta",r.status===400&&r.body.ok===false&&Number(row?.valor)===0.01&&Number(row?.valor_pago)===0&&row?.status==="PENDENTE"&&row?.descricao===tag&&row?.observacoes===tag);}
   const update=await call(kind,"PUT",ids[0],input("0.30"));const row=(await db.query("SELECT valor,valor_pago,status FROM "+table+" WHERE id=$1",[ids[0]])).rows[0];
   add(kind+" edição válida mantém centavos e ausência de lançamentos",update.status===200&&update.body.ok===true&&Number(row?.valor)===0.30&&Number(row?.valor_pago)===0&&row?.status==="PENDENTE"&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[ids[0]])).rowCount===0);
   const list=await call(kind,"GET");add(kind+" leitura retorna as três contas e valores corretos",list.status===200&&[0.30,0.29,1].every((valor,i)=>list.body.contas?.some((c:any)=>c.id===ids[i]&&Number(c.valor)===valor&&Number(c.valor_pago)===0&&Number(c.saldo)===valor)));
   for(const id of ids){const gone=await call(kind,"DELETE",id);add(kind+" exclusão HTTP remove fixture própria "+ids.indexOf(id),gone.status===200&&gone.body.ok===true&&(await db.query("SELECT id FROM "+table+" WHERE id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);}
  }
  add("Automações permanecem desligadas",await flags());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Cadastro, edição, leitura e exclusão HTTP real de contas fictícias próprias, sem pagamentos. Não certifica concorrência de edição/exclusão, vínculos reais ou banco externo."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{await cleanup().catch(()=>{});}
}
