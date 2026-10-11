import {db} from "@/lib/db";
import {parseManualAccountInput,lockManualAccountParty} from "@/lib/manual-account-input";
export async function createManualAccount(tipo:"pagar"|"receber",body:unknown){
 let input;
 try{input=parseManualAccountInput(tipo,body)}catch(e){return Response.json({ok:false,erro:(e as Error).message},{status:400})}
 const c=await db.connect();
 try{
  await c.query("BEGIN");await c.query("SET LOCAL lock_timeout='5s'");
  if(!await lockManualAccountParty(c,tipo,input.partyId)){
   await c.query("ROLLBACK");return Response.json({ok:false,erro:"Cliente ou fornecedor não encontrado."},{status:400});
  }
  const {partyId,descricao,valor,vencimento,observacoes,clienteNome}=input;
  const result=tipo==="pagar"?
   await c.query("INSERT INTO contas_pagar(fornecedor_id,descricao,valor,vencimento,status,valor_pago,observacoes) VALUES($1,$2,$3,$4,'PENDENTE',0,$5) RETURNING id",[partyId,descricao,valor,vencimento,observacoes]):
   await c.query("INSERT INTO contas_receber(processo_id,cliente_id,descricao,valor,vencimento,status,origem,valor_pago,observacoes,cliente_nome_manual) VALUES(NULL,$1,$2,$3,$4,'PENDENTE','MANUAL',0,$5,$6) RETURNING id",[partyId,descricao,valor,vencimento,observacoes,clienteNome]);
  await c.query("COMMIT");return Response.json({ok:true,id:result.rows[0].id},{status:201});
 }catch(e){await c.query("ROLLBACK");const busy=(e as {code?:string})?.code==="55P03";return Response.json({ok:false,erro:busy?"Cadastro em atualização. Aguarde e tente novamente.":"Não foi possível cadastrar a conta."},{status:busy?503:500})}
 finally{c.release()}
}
