import {db} from "@/lib/db";
import {parseManualAccountInput,lockManualAccountParty} from "@/lib/manual-account-input";
import {ensureManualAccountIdempotencySchema,manualAccountRequestKey,manualAccountHash} from "@/lib/manual-account-idempotency";
import {falharCadastroUI84} from "@/lib/homologacao-contas-cadastro-ui";
export async function createManualAccount(tipo:"pagar"|"receber",body:unknown,usuarioId:string){
 let input,key;
 try{input=parseManualAccountInput(tipo,body);key=manualAccountRequestKey(body)}catch(e){return Response.json({ok:false,erro:(e as Error).message},{status:400})}
 await ensureManualAccountIdempotencySchema();
 const hash=manualAccountHash(input);
 const c=await db.connect();
 try{
  await c.query("BEGIN");await c.query("SET LOCAL lock_timeout='5s'");
  if(key){
   await c.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))",[usuarioId+":"+tipo,key]);
   const cached=(await c.query("SELECT solicitacao_hash,resposta FROM contas_manuais_solicitacoes WHERE usuario_id=$1 AND tipo=$2 AND solicitacao_id=$3",[usuarioId,tipo,key])).rows[0];
   if(cached){
    if(cached.solicitacao_hash!==hash){await c.query("ROLLBACK");return Response.json({ok:false,erro:"Esta solicitação já foi usada com outros dados."},{status:409})}
    await c.query("COMMIT");await falharCadastroUI84(tipo,cached.resposta.id,usuarioId,key,true);return Response.json({...cached.resposta,repetido:true},{status:201});
   }
  }
  if(!await lockManualAccountParty(c,tipo,input.partyId)){
   await c.query("ROLLBACK");return Response.json({ok:false,erro:"Cliente ou fornecedor não encontrado."},{status:400});
  }
  const {partyId,descricao,valor,vencimento,observacoes,clienteNome}=input;
  const result=tipo==="pagar"?
   await c.query("INSERT INTO contas_pagar(fornecedor_id,descricao,valor,vencimento,status,valor_pago,observacoes) VALUES($1,$2,$3,$4,'PENDENTE',0,$5) RETURNING id",[partyId,descricao,valor,vencimento,observacoes]):
   await c.query("INSERT INTO contas_receber(processo_id,cliente_id,descricao,valor,vencimento,status,origem,valor_pago,observacoes,cliente_nome_manual) VALUES(NULL,$1,$2,$3,$4,'PENDENTE','MANUAL',0,$5,$6) RETURNING id",[partyId,descricao,valor,vencimento,observacoes,clienteNome]);
  const resposta={ok:true,id:result.rows[0].id};
  if(key)await c.query("INSERT INTO contas_manuais_solicitacoes(usuario_id,tipo,solicitacao_id,solicitacao_hash,conta_id,resposta) VALUES($1,$2,$3,$4,$5,$6::jsonb)",[usuarioId,tipo,key,hash,resposta.id,JSON.stringify(resposta)]);
  await c.query("COMMIT");if(await falharCadastroUI84(tipo,resposta.id,usuarioId,key))return Response.json({ok:false,erro:"Resposta de cadastro fictício temporariamente indisponível."},{status:503});return Response.json(resposta,{status:201});
 }catch(e){await c.query("ROLLBACK");const busy=(e as {code?:string})?.code==="55P03";return Response.json({ok:false,erro:busy?"Cadastro em atualização. Aguarde e tente novamente.":"Não foi possível cadastrar a conta."},{status:busy?503:500})}
 finally{c.release()}
}
