import {createHash} from "crypto";
import {db} from "@/lib/db";
import {getSession} from "@/lib/auth";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";

export async function registrarBaixaManual(request:Request,id:string,tipo:"PAGAR"|"RECEBER"){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const body=await request.json().catch(()=>null),valor=Number(body?.valor),key=body?.solicitacao_id;
 if(!Number.isFinite(valor)||valor<=0||Math.abs(valor*100-Math.round(valor*100))>0.000001)return Response.json({ok:false,erro:"Informe um valor válido."},{status:400});
 if(typeof key!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))return Response.json({ok:false,erro:"Atualize a página para identificar a solicitação."},{status:400});
 const observation=String(body?.observacao||"").trim()||null;
 const hash=createHash("sha256").update(JSON.stringify({valor,observacao:observation})).digest("hex");
 const account=tipo==="PAGAR"?"contas_pagar":"contas_receber";
 const ledger=tipo==="PAGAR"?"pagamentos_contas_pagar":"recebimentos_manuais";
 const fk=tipo==="PAGAR"?"conta_pagar_id":"conta_receber_id";
 await ensureFinanceSchema();
 const installed=await db.query(`SELECT EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname=current_schema() AND indexname=$1) AS ok`,[ledger+"_solicitacao_unica"]);
 if(!installed.rows[0]?.ok)return Response.json({ok:false,erro:"A migração de baixas manuais ainda não foi instalada."},{status:503});
 const client=await db.connect();let commitStarted=false;
 try{
  await client.query("BEGIN");await client.query("SET LOCAL lock_timeout='3s'");
  const r=await client.query(`SELECT valor,COALESCE(valor_pago,0) AS valor_pago FROM ${account} WHERE id=$1${tipo==="RECEBER"?" AND COALESCE(origem,'MANUAL')='MANUAL'":""} FOR UPDATE`,[id]);
  if(!r.rowCount)throw Error("Conta não encontrada.");
  const total=Number(r.rows[0].valor),paid=Number(r.rows[0].valor_pago);
  const sum=await client.query(`SELECT COALESCE(SUM(valor),0)::numeric AS total FROM ${ledger} WHERE ${fk}=$1`,[id]);
  if(!Number.isFinite(total)||!Number.isFinite(paid)||total<=0||paid<0||paid>total+0.005||Math.abs(Number(sum.rows[0].total)-paid)>0.005)throw Error("Saldo divergente do histórico de baixas.");
  const prior=await client.query(`SELECT solicitacao_hash,registrado_por FROM ${ledger} WHERE ${fk}=$1 AND solicitacao_id=$2`,[id,key]);
  if(prior.rowCount){
   if(String(prior.rows[0].registrado_por)!==String(session.userId)){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:"Esta solicitação pertence a outro usuário."},{status:409});
   }
   if(prior.rows[0].solicitacao_hash!==hash){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:"Solicitação já utilizada com dados diferentes."},{status:409});
   }
   await client.query("ROLLBACK");
   return Response.json({ok:true,ja_registrado:true,valor_pago:paid,saldo:Math.max(0,total-paid),status:paid+0.005>=total?"PAGO":paid>0?"PARCIAL":"PENDENTE"});
  }
  if(valor>Math.max(0,total-paid)+0.005)throw Error("O valor informado é maior que o saldo da conta.");
  const next=Math.min(total,Math.round((paid+valor)*100)/100),status=next+0.005>=total?"PAGO":"PARCIAL";
  await client.query(`INSERT INTO ${ledger}(${fk},valor,observacao,registrado_por,solicitacao_id,solicitacao_hash) VALUES($1,$2,$3,$4,$5,$6)`,[id,valor,observation,session.userId,key,hash]);
  await client.query(`UPDATE ${account} SET valor_pago=$1,status=$2,atualizado_em=now() WHERE id=$3`,[next,status,id]);
  commitStarted=true;await client.query("COMMIT");
  return Response.json({ok:true,valor_pago:next,saldo:Math.max(0,total-next),status});
 }catch(e:any){
  await client.query("ROLLBACK").catch(()=>{});
  if(commitStarted)return Response.json({ok:false,resultado_incerto:true,erro:"Consulte o saldo antes de reenviar. A mesma solicitação pode ser repetida sem duplicar a baixa."},{status:503});
  return Response.json({ok:false,erro:e.message||"Não foi possível registrar a baixa."},{status:400});
 }finally{client.release()}
}
