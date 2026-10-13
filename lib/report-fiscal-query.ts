export function queryReportFiscal(client:any,bounds:{inicio:string|null;fim:string|null}){
 const params:string[]=[],where:string[]=[];
 if(bounds.inicio!==null){params.push(bounds.inicio);where.push("criado_em>=$"+params.length+"::timestamptz");}
 if(bounds.fim!==null){params.push(bounds.fim);where.push("criado_em<$"+params.length+"::timestamptz");}
 return client.query(`SELECT COUNT(*)::int AS total,
  COUNT(*) FILTER(WHERE status='RASCUNHO')::int AS rascunhos,
  COUNT(*) FILTER(WHERE status='AUTORIZADA')::int AS autorizadas,
  COUNT(*) FILTER(WHERE status IN('ERRO','REJEITADA'))::int AS erros
  FROM fiscal_documentos${where.length?" WHERE "+where.join(" AND "):""}`,params);
}
