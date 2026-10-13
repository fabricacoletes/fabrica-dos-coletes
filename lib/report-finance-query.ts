export function queryReportFinance(client:any,bounds:{inicio:string|null;fim:string|null}){
 const params:string[]=[];
 let start:number|undefined,end:number|undefined;
 if(bounds.inicio!==null){params.push(bounds.inicio);start=params.length;}
 if(bounds.fim!==null){params.push(bounds.fim);end=params.length;}
 const period=(column:string)=>{
  const where:string[]=[];
  if(start)where.push(column+">=$"+start+"::timestamptz");
  if(end)where.push(column+"<$"+end+"::timestamptz");
  return where.length?" AND "+where.join(" AND "):"";
 };
 const timestamp=period("criado_em");
 const cardDate=period("(data_repasse::timestamp AT TIME ZONE 'America/Bahia')");
 return client.query(`
  SELECT
   COALESCE((SELECT SUM(valor) FROM pagamentos WHERE forma<>'CARTAO'${timestamp}),0)+
   COALESCE((SELECT SUM(valor) FROM recebimentos_manuais WHERE true${timestamp}),0)+
   COALESCE((SELECT SUM(CASE WHEN COALESCE(modo_taxa,'LIQUIDO')='SEPARAR' THEN COALESCE(valor_bruto,valor) ELSE COALESCE(valor_liquido,valor) END)
    FROM repasses_cartao WHERE true${cardDate}),0) AS entradas,
   COALESCE((SELECT SUM(valor) FROM pagamentos_contas_pagar WHERE true${timestamp}),0)+
   COALESCE((SELECT SUM(COALESCE(taxa,0)) FROM repasses_cartao WHERE COALESCE(modo_taxa,'LIQUIDO')='SEPARAR'${cardDate}),0) AS saidas
 `,params);
}
