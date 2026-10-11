// Call under the account row lock; never repair divergent records automatically.
export async function validarRazaoManual(client:any,tipo:"pagar"|"receber",conta:{id:string;valor:any;valor_pago:any}){
 const ledger=tipo==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=tipo==="pagar"?"conta_pagar_id":"conta_receber_id";
 const row=(await client.query("SELECT COALESCE(sum(valor),0) AS pago,count(*) FILTER(WHERE valor<=0) AS invalidos FROM "+ledger+" WHERE "+fk+"=$1",[conta.id])).rows[0];
 const total=Number(conta.valor),resumo=Number(conta.valor_pago),registrado=Number(row.pago);
 const valores=[total,resumo,registrado];
 const cents=valores.map(n=>Math.round(n*100));
 if(valores.some((n,i)=>!Number.isFinite(n)||n<0||!Number.isSafeInteger(cents[i])||Math.abs(n*100-cents[i])>1e-7)||total<=0||Number(row.invalidos)>0||cents[2]>cents[0]||cents[1]!==cents[2])throw Error("Valores financeiros divergentes. Confira os lançamentos registrados antes de continuar.");
 return registrado;
}
