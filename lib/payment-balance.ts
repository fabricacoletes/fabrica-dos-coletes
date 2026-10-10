// Call under the process row lock used by all payment writers.
// Never create payments or repair financial records from cached totals.
export async function validarSaldoRegistrado(client:any,processo:{id:string;valor_total:any;valor_pago:any}){
  const r=await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS pago FROM pagamentos WHERE processo_id=$1",[processo.id]);
  const registrado=Number(r.rows[0]?.pago??0),resumo=Number(processo.valor_pago??0),total=Number(processo.valor_total??0);
  if(!Number.isFinite(registrado)||!Number.isFinite(resumo)||!Number.isFinite(total)||registrado<0||resumo<0||registrado>total+0.005||Math.abs(registrado-resumo)>0.005){
    throw new Error("Valores financeiros divergentes. Confira os pagamentos registrados antes de avançar produção ou entrega.");
  }
  return registrado;
}
