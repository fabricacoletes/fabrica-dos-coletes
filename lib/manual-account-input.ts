import {financeAccountValue} from "@/lib/finance-account-value";
export type ManualAccountInput={descricao:string;valor:number;vencimento:string|null;partyId:string|null;observacoes:string|null;clienteNome:string|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function optionalText(value:unknown):string|null {
 if(value===undefined||value===null)return null;
 if(typeof value!=="string")throw Error("Informe texto válido nos campos da conta.");
 return value.trim()||null;
}
export function parseManualAccountInput(tipo:"pagar"|"receber",body:unknown):ManualAccountInput {
 if(!body||typeof body!=="object"||Array.isArray(body))throw Error("Informe os dados da conta em um objeto válido.");
 const b=body as Record<string,unknown>,descricao=optionalText(b.descricao),valor=financeAccountValue(b.valor);
 if(!descricao||valor===null)throw Error("Informe uma descrição e um valor positivo com no máximo duas casas decimais.");
 const partyId=optionalText(tipo==="pagar"?b.fornecedor_id:b.cliente_id);
 if(partyId&&!uuid.test(partyId))throw Error("Identificador de cliente ou fornecedor inválido.");
 const clienteNome=tipo==="receber"?optionalText(b.cliente_nome_manual):null;
 if(tipo==="receber"&&!partyId&&!clienteNome)throw Error("Informe o cliente.");
 const vencimento=optionalText(b.vencimento);
 if(vencimento){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(vencimento))throw Error("Informe um vencimento válido no formato AAAA-MM-DD.");
  const [year,month,day]=vencimento.split("-").map(Number);
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  if(year<1||month<1||month>12||day<1||day>days[month-1])throw Error("Informe uma data de vencimento existente.");
 }
 return {descricao,valor,vencimento,partyId,observacoes:optionalText(b.observacoes),clienteNome:partyId?null:clienteNome};
}
// Caller owns the transaction; retain the reference until its account write commits.
export async function lockManualAccountParty(client:{query:Function},tipo:"pagar"|"receber",id:string|null){
 if(!id)return true;
 const table=tipo==="pagar"?"fornecedores":"clientes";
 return (await client.query("SELECT id FROM "+table+" WHERE id=$1 FOR KEY SHARE",[id])).rowCount===1;
}
