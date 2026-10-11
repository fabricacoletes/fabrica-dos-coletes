import {db} from "@/lib/db";
import {parseManualAccountInput,lockManualAccountParty,ManualAccountInput} from "@/lib/manual-account-input";
import {validarRazaoManual} from "@/lib/manual-payment-balance";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function mutateManualAccount(tipo:"pagar"|"receber",id:string,method:"PUT"|"DELETE",body:any=null){
 if(!uuid.test(id))return Response.json({ok:false,erro:"Identificador de conta inválido."},{status:400});
 let input:ManualAccountInput|undefined;
 if(method==="PUT")try{input=parseManualAccountInput(tipo,body)}catch(e){return Response.json({ok:false,erro:(e as Error).message},{status:400})}
 const table=tipo==="pagar"?"contas_pagar":"contas_receber",ledger=tipo==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=tipo==="pagar"?"conta_pagar_id":"conta_receber_id";
 const manual=tipo==="receber"?" AND COALESCE(origem,'MANUAL')='MANUAL'":"";
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='5s'");
  const row=(await client.query("SELECT valor,COALESCE(valor_pago,0) AS valor_pago FROM "+table+" WHERE id=$1"+manual+" FOR UPDATE",[id])).rows[0];
  const reject=async(status:number,erro:string)=>{await client.query("ROLLBACK");return Response.json({ok:false,erro},{status})};
  if(!row)return await reject(404,"Conta manual não encontrada.");
  try{await validarRazaoManual(client,tipo,{id,...row})}catch{return await reject(409,"Valores financeiros divergentes. Confira os lançamentos registrados antes de continuar.")}
  if(method==="DELETE"){
   const count=(await client.query("SELECT count(*)::int AS total FROM "+ledger+" WHERE "+fk+"=$1",[id])).rows[0].total;
   if(count>0)return await reject(409,"Esta conta possui lançamentos registrados e não pode ser excluída.");
   await client.query("DELETE FROM "+table+" WHERE id=$1"+manual,[id]);
  }else{
   const {partyId,clienteNome,descricao,valor,vencimento,observacoes}=input!;
   if(!await lockManualAccountParty(client,tipo,partyId))return await reject(400,"Cliente ou fornecedor não encontrado.");
   const pago=Number(row.valor_pago);
   if(Math.round(valor*100)<Math.round(pago*100))return await reject(400,"O valor total não pode ser menor que o valor já registrado.");
   const status=pago<=0?"PENDENTE":Math.round(pago*100)>=Math.round(valor*100)?"PAGO":"PARCIAL";
   if(tipo==="pagar")await client.query(`UPDATE contas_pagar SET fornecedor_id=$1,descricao=$2,valor=$3,vencimento=$4,status=$5,observacoes=$6,atualizado_em=now() WHERE id=$7`,[partyId,descricao,valor,vencimento,status,observacoes,id]);
   else await client.query(`UPDATE contas_receber SET cliente_id=$1,cliente_nome_manual=$2,descricao=$3,valor=$4,vencimento=$5,status=$6,observacoes=$7,atualizado_em=now() WHERE id=$8 AND COALESCE(origem,'MANUAL')='MANUAL'`,[partyId,clienteNome,descricao,valor,vencimento,status,observacoes,id]);
  }
  await client.query("COMMIT");return Response.json({ok:true});
 }catch(e){await client.query("ROLLBACK");return Response.json({ok:false,erro:(e as {code?:string})?.code==="55P03"?"Conta em atualização. Aguarde e tente novamente.":"Não foi possível alterar a conta."},{status:(e as {code?:string})?.code==="55P03"?503:500});}
 finally{client.release()}
}
